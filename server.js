const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const wav = require('node-wav');
const FFT = require('fft-js').fft;
const FFTUtil = require('fft-js').util;

const app = express();
const PORT = 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// 配置文件上传
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = 'uploads';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir);
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({ storage: storage });

// 降噪处理函数
function denoiseAudio(audioData, sampleRate) {
  // 1. 预加重滤波器 - 增强高频成分
  const preEmphasis = 0.97;
  const preEmphasized = new Float32Array(audioData.length);
  preEmphasized[0] = audioData[0];
  for (let i = 1; i < audioData.length; i++) {
    preEmphasized[i] = audioData[i] - preEmphasis * audioData[i - 1];
  }
  
  // 2. 低通滤波器 - 移除高频噪声
  const cutoffFreq = 3000; // 截止频率3kHz
  const rc = 1.0 / (cutoffFreq * 2 * Math.PI);
  const dt = 1.0 / sampleRate;
  const alpha = dt / (rc + dt);
  
  const filteredData = new Float32Array(preEmphasized.length);
  filteredData[0] = preEmphasized[0];
  
  for (let i = 1; i < preEmphasized.length; i++) {
    filteredData[i] = alpha * preEmphasized[i] + (1 - alpha) * filteredData[i - 1];
  }
  
  // 3. 自适应噪声门限处理
  // 计算信号的RMS能量
  const windowSize = Math.floor(sampleRate * 0.02); // 20ms窗口
  const rmsValues = [];
  
  for (let i = 0; i < filteredData.length - windowSize; i += windowSize) {
    let sum = 0;
    for (let j = i; j < i + windowSize && j < filteredData.length; j++) {
      sum += filteredData[j] * filteredData[j];
    }
    rmsValues.push(Math.sqrt(sum / windowSize));
  }
  
  // 使用RMS值的百分位数作为噪声门限
  const sortedRMS = [...rmsValues].sort((a, b) => a - b);
  const noiseThreshold = sortedRMS[Math.floor(sortedRMS.length * 0.3)] * 2; // 30%百分位数的2倍
  
  const denoisedData = new Float32Array(filteredData.length);
  for (let i = 0; i < filteredData.length; i++) {
    const windowIndex = Math.floor(i / windowSize);
    const currentRMS = rmsValues[Math.min(windowIndex, rmsValues.length - 1)];
    
    if (currentRMS > noiseThreshold) {
      denoisedData[i] = filteredData[i];
    } else {
      // 软门限：逐渐衰减而不是完全静音
      const ratio = currentRMS / noiseThreshold;
      denoisedData[i] = filteredData[i] * Math.max(0, ratio - 0.1) / 0.9;
    }
  }
  
  // 4. 中值滤波 - 移除脉冲噪声
  const medianWindowSize = 5;
  const medianFiltered = new Float32Array(denoisedData.length);
  
  for (let i = 0; i < denoisedData.length; i++) {
    const start = Math.max(0, i - Math.floor(medianWindowSize / 2));
    const end = Math.min(denoisedData.length, i + Math.floor(medianWindowSize / 2) + 1);
    const window = Array.from(denoisedData.slice(start, end)).sort((a, b) => a - b);
    medianFiltered[i] = window[Math.floor(window.length / 2)];
  }
  
  return medianFiltered;
}

// 音高检测函数
function detectPitch(audioData, sampleRate) {
  // 首先进行降噪处理
  const denoisedData = denoiseAudio(audioData, sampleRate);
  const windowSize = 2048;
  const hopSize = 512;
  const pitches = [];
  
  for (let i = 0; i < denoisedData.length - windowSize; i += hopSize) {
    const window = denoisedData.slice(i, i + windowSize);
    
    // 应用汉明窗
    const hammingWindow = window.map((sample, index) => {
      return sample * (0.54 - 0.46 * Math.cos(2 * Math.PI * index / (windowSize - 1)));
    });
    
    // FFT分析
    const fftResult = FFT(hammingWindow);
    const magnitudes = FFTUtil.fftMag(fftResult);
    
    // 找到最大幅度对应的频率
    let maxMagnitude = 0;
    let maxIndex = 0;
    
    for (let j = 1; j < magnitudes.length / 2; j++) {
      if (magnitudes[j] > maxMagnitude) {
        maxMagnitude = magnitudes[j];
        maxIndex = j;
      }
    }
    
    const frequency = (maxIndex * sampleRate) / windowSize;
    
    // 只保留合理的音高范围 (80Hz - 2000Hz)
    if (frequency > 80 && frequency < 2000 && maxMagnitude > 0.01) {
      pitches.push(frequency);
    }
  }
  
  return pitches;
}

// 频率转换为音符
function frequencyToNote(frequency) {
  const A4 = 440;
  const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  
  const semitones = Math.round(12 * Math.log2(frequency / A4));
  const noteIndex = (semitones + 9 + 12 * 10) % 12; // +9 因为A是第9个音符
  const octave = Math.floor((semitones + 9) / 12) + 4;
  
  return {
    note: noteNames[noteIndex],
    octave: octave,
    frequency: frequency
  };
}

// 生成简谱
function generateNotation(pitches) {
  if (pitches.length === 0) return [];
  
  const notes = pitches.map(pitch => frequencyToNote(pitch));
  const notation = [];
  
  // 简化音符序列，合并相似的音符
  let currentNote = notes[0];
  let duration = 1;
  
  for (let i = 1; i < notes.length; i++) {
    if (notes[i].note === currentNote.note && Math.abs(notes[i].octave - currentNote.octave) <= 1) {
      duration++;
    } else {
      notation.push({
        note: currentNote.note,
        octave: currentNote.octave,
        duration: Math.min(duration, 8) // 限制最大持续时间
      });
      currentNote = notes[i];
      duration = 1;
    }
  }
  
  // 添加最后一个音符
  notation.push({
    note: currentNote.note,
    octave: currentNote.octave,
    duration: Math.min(duration, 8)
  });
  
  return notation;
}

// API路由
app.post('/upload-audio', upload.single('audio'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: '没有上传音频文件' });
    }
    
    const audioPath = req.file.path;
    
    // 读取WAV文件
    const buffer = fs.readFileSync(audioPath);
    const result = wav.decode(buffer);
    
    if (!result || !result.channelData || result.channelData.length === 0) {
      return res.status(400).json({ error: '无法解析音频文件' });
    }
    
    // 使用第一个声道的数据
    const audioData = result.channelData[0];
    const sampleRate = result.sampleRate;
    
    // 检测音高
    const pitches = detectPitch(audioData, sampleRate);
    
    // 生成简谱
    const notation = generateNotation(pitches);
    
    // 清理临时文件
    fs.unlinkSync(audioPath);
    
    res.json({
      success: true,
      notation: notation,
      pitchCount: pitches.length
    });
    
  } catch (error) {
    console.error('处理音频时出错:', error);
    res.status(500).json({ error: '处理音频时出错: ' + error.message });
  }
});

// 启动服务器
app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});

module.exports = app;