class HummingToNotation {
    constructor() {
        this.mediaRecorder = null;
        this.audioChunks = [];
        this.recordedAudio = null;
        this.isRecording = false;
        this.startTime = null;
        this.timerInterval = null;
        this.audioContext = null;
        this.analyser = null;
        this.microphone = null;
        this.animationId = null;
        
        this.initializeElements();
        this.bindEvents();
        this.initializeAudioContext();
    }
    
    initializeElements() {
        this.recordBtn = document.getElementById('recordBtn');
        this.stopBtn = document.getElementById('stopBtn');
        this.playBtn = document.getElementById('playBtn');
        this.uploadBtn = document.getElementById('uploadBtn');
        this.audioFile = document.getElementById('audioFile');
        this.processBtn = document.getElementById('processBtn');
        this.statusText = document.getElementById('statusText');
        this.timer = document.getElementById('timer');
        this.recordingIndicator = document.getElementById('recordingIndicator');
        this.visualizer = document.getElementById('visualizer');
        this.loadingSection = document.getElementById('loadingSection');
        this.resultSection = document.getElementById('resultSection');
        this.notationDisplay = document.getElementById('notationDisplay');
        this.playNotationBtn = document.getElementById('playNotationBtn');
        this.stopNotationBtn = document.getElementById('stopNotationBtn');
        this.downloadBtn = document.getElementById('downloadBtn');
        this.resetBtn = document.getElementById('resetBtn');
        
        // 播放相关变量
        this.currentNotation = null;
        this.isPlayingNotation = false;
        this.playbackTimeout = null;
        
        this.canvas = this.visualizer;
        this.canvasCtx = this.canvas.getContext('2d');
    }
    
    bindEvents() {
        this.recordBtn.addEventListener('click', () => this.startRecording());
        this.stopBtn.addEventListener('click', () => this.stopRecording());
        this.playBtn.addEventListener('click', () => this.playRecording());
        this.uploadBtn.addEventListener('click', () => this.audioFile.click());
        this.audioFile.addEventListener('change', (e) => this.handleFileUpload(e));
        this.processBtn.addEventListener('click', () => this.processAudio());
        this.playNotationBtn.addEventListener('click', () => this.playNotation());
        this.stopNotationBtn.addEventListener('click', () => this.stopNotationPlayback());
        this.downloadBtn.addEventListener('click', () => this.downloadNotation());
        this.resetBtn.addEventListener('click', () => this.reset());
    }
    
    async initializeAudioContext() {
        try {
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        } catch (error) {
            console.error('音频上下文初始化失败:', error);
        }
    }
    
    async startRecording() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ 
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    sampleRate: 44100
                } 
            });
            
            this.mediaRecorder = new MediaRecorder(stream, {
                mimeType: 'audio/webm;codecs=opus'
            });
            
            this.audioChunks = [];
            
            this.mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    this.audioChunks.push(event.data);
                }
            };
            
            this.mediaRecorder.onstop = () => {
                const audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
                this.recordedAudio = audioBlob;
                this.enableProcessButton();
                this.stopVisualization();
            };
            
            this.mediaRecorder.start(100);
            this.isRecording = true;
            this.startTime = Date.now();
            
            this.updateUI('recording');
            this.startTimer();
            this.startVisualization(stream);
            
        } catch (error) {
            console.error('录音启动失败:', error);
            alert('无法访问麦克风，请检查权限设置');
        }
    }
    
    stopRecording() {
        if (this.mediaRecorder && this.isRecording) {
            this.mediaRecorder.stop();
            this.mediaRecorder.stream.getTracks().forEach(track => track.stop());
            this.isRecording = false;
            
            this.updateUI('stopped');
            this.stopTimer();
        }
    }
    
    playRecording() {
        if (this.recordedAudio) {
            const audioUrl = URL.createObjectURL(this.recordedAudio);
            const audio = new Audio(audioUrl);
            audio.play();
        }
    }
    
    handleFileUpload(event) {
        const file = event.target.files[0];
        if (file) {
            this.recordedAudio = file;
            this.enableProcessButton();
            this.statusText.textContent = `已选择文件: ${file.name}`;
        }
    }
    
    async processAudio() {
        if (!this.recordedAudio) {
            alert('请先录音或选择音频文件');
            return;
        }
        
        this.showLoading();
        
        try {
            // 如果是webm格式，需要转换为wav
            let audioToUpload = this.recordedAudio;
            
            if (this.recordedAudio.type.includes('webm')) {
                audioToUpload = await this.convertToWav(this.recordedAudio);
            }
            
            const formData = new FormData();
            formData.append('audio', audioToUpload, 'recording.wav');
            
            const response = await fetch('/upload-audio', {
                method: 'POST',
                body: formData
            });
            
            const result = await response.json();
            
            if (result.success) {
                this.displayNotation(result.notation);
            } else {
                throw new Error(result.error || '处理失败');
            }
            
        } catch (error) {
            console.error('处理音频时出错:', error);
            alert('处理音频时出错: ' + error.message);
        } finally {
            this.hideLoading();
        }
    }
    
    async convertToWav(webmBlob) {
        return new Promise((resolve, reject) => {
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const fileReader = new FileReader();
            
            fileReader.onload = async (e) => {
                try {
                    const arrayBuffer = e.target.result;
                    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
                    
                    // 转换为WAV格式
                    const wavBuffer = this.audioBufferToWav(audioBuffer);
                    const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
                    
                    resolve(wavBlob);
                } catch (error) {
                    reject(error);
                }
            };
            
            fileReader.onerror = reject;
            fileReader.readAsArrayBuffer(webmBlob);
        });
    }
    
    audioBufferToWav(buffer) {
        const length = buffer.length;
        const numberOfChannels = buffer.numberOfChannels;
        const sampleRate = buffer.sampleRate;
        const arrayBuffer = new ArrayBuffer(44 + length * numberOfChannels * 2);
        const view = new DataView(arrayBuffer);
        
        // WAV文件头
        const writeString = (offset, string) => {
            for (let i = 0; i < string.length; i++) {
                view.setUint8(offset + i, string.charCodeAt(i));
            }
        };
        
        writeString(0, 'RIFF');
        view.setUint32(4, 36 + length * numberOfChannels * 2, true);
        writeString(8, 'WAVE');
        writeString(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, numberOfChannels, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * numberOfChannels * 2, true);
        view.setUint16(32, numberOfChannels * 2, true);
        view.setUint16(34, 16, true);
        writeString(36, 'data');
        view.setUint32(40, length * numberOfChannels * 2, true);
        
        // 音频数据
        let offset = 44;
        for (let i = 0; i < length; i++) {
            for (let channel = 0; channel < numberOfChannels; channel++) {
                const sample = Math.max(-1, Math.min(1, buffer.getChannelData(channel)[i]));
                view.setInt16(offset, sample * 0x7FFF, true);
                offset += 2;
            }
        }
        
        return arrayBuffer;
    }
    
    startVisualization(stream) {
        if (!this.audioContext) return;
        
        this.analyser = this.audioContext.createAnalyser();
        this.microphone = this.audioContext.createMediaStreamSource(stream);
        this.microphone.connect(this.analyser);
        
        this.analyser.fftSize = 256;
        const bufferLength = this.analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        
        const draw = () => {
            if (!this.isRecording) return;
            
            this.animationId = requestAnimationFrame(draw);
            
            this.analyser.getByteFrequencyData(dataArray);
            
            this.canvasCtx.fillStyle = '#f8f9fa';
            this.canvasCtx.fillRect(0, 0, this.canvas.width, this.canvas.height);
            
            const barWidth = (this.canvas.width / bufferLength) * 2.5;
            let barHeight;
            let x = 0;
            
            for (let i = 0; i < bufferLength; i++) {
                barHeight = (dataArray[i] / 255) * this.canvas.height;
                
                const gradient = this.canvasCtx.createLinearGradient(0, this.canvas.height - barHeight, 0, this.canvas.height);
                gradient.addColorStop(0, '#667eea');
                gradient.addColorStop(1, '#764ba2');
                
                this.canvasCtx.fillStyle = gradient;
                this.canvasCtx.fillRect(x, this.canvas.height - barHeight, barWidth, barHeight);
                
                x += barWidth + 1;
            }
        };
        
        draw();
    }
    
    stopVisualization() {
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
        }
        
        // 清空画布
        this.canvasCtx.fillStyle = '#f8f9fa';
        this.canvasCtx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    
    startTimer() {
        this.timerInterval = setInterval(() => {
            const elapsed = Date.now() - this.startTime;
            const seconds = Math.floor(elapsed / 1000);
            const minutes = Math.floor(seconds / 60);
            const displaySeconds = seconds % 60;
            
            this.timer.textContent = 
                `${minutes.toString().padStart(2, '0')}:${displaySeconds.toString().padStart(2, '0')}`;
        }, 1000);
    }
    
    stopTimer() {
        if (this.timerInterval) {
            clearInterval(this.timerInterval);
        }
    }
    
    updateUI(state) {
        switch (state) {
            case 'recording':
                this.recordBtn.disabled = true;
                this.stopBtn.disabled = false;
                this.playBtn.disabled = true;
                this.processBtn.disabled = true;
                this.statusText.textContent = '正在录音...';
                this.recordingIndicator.classList.add('recording');
                break;
                
            case 'stopped':
                this.recordBtn.disabled = false;
                this.stopBtn.disabled = true;
                this.playBtn.disabled = false;
                this.statusText.textContent = '录音完成';
                this.recordingIndicator.classList.remove('recording');
                break;
        }
    }
    
    enableProcessButton() {
        this.processBtn.disabled = false;
    }
    
    showLoading() {
        this.loadingSection.style.display = 'block';
        this.resultSection.style.display = 'none';
    }
    
    hideLoading() {
        this.loadingSection.style.display = 'none';
    }
    
    displayNotation(notation) {
        this.notationDisplay.innerHTML = '';
        this.currentNotation = notation; // 保存简谱数据用于播放
        
        if (notation.length === 0) {
            this.notationDisplay.innerHTML = '<p>未检测到明显的音调，请尝试更清晰地哼唱</p>';
            this.playNotationBtn.disabled = true;
        } else {
            notation.forEach((note, index) => {
                const noteElement = document.createElement('div');
                noteElement.className = 'note';
                noteElement.innerHTML = `
                    <span class="note-name">${note.note}${note.octave}</span>
                    <span class="note-duration">时长: ${note.duration}</span>
                `;
                this.notationDisplay.appendChild(noteElement);
            });
            this.playNotationBtn.disabled = false;
        }
        
        this.resultSection.style.display = 'block';
    }
    
    // 音符到频率的映射
    noteToFrequency(note, octave) {
        const noteFrequencies = {
            'C': 261.63, 'C#': 277.18, 'D': 293.66, 'D#': 311.13,
            'E': 329.63, 'F': 349.23, 'F#': 369.99, 'G': 392.00,
            'G#': 415.30, 'A': 440.00, 'A#': 466.16, 'B': 493.88
        };
        
        const baseFreq = noteFrequencies[note] || 440;
        // 调整八度，C4是中央C
        const octaveMultiplier = Math.pow(2, octave - 4);
        return baseFreq * octaveMultiplier;
    }
    
    // 生成音调
    generateTone(frequency, duration, audioContext) {
        const sampleRate = audioContext.sampleRate;
        const numSamples = Math.floor(sampleRate * duration);
        const buffer = audioContext.createBuffer(1, numSamples, sampleRate);
        const data = buffer.getChannelData(0);
        
        for (let i = 0; i < numSamples; i++) {
            const t = i / sampleRate;
            // 使用正弦波生成音调，添加包络以避免爆音
            const envelope = Math.exp(-t * 2); // 指数衰减包络
            data[i] = Math.sin(2 * Math.PI * frequency * t) * envelope * 0.3;
        }
        
        return buffer;
    }
    
    // 播放简谱
    async playNotation() {
        if (!this.currentNotation || this.currentNotation.length === 0) {
            alert('没有可播放的简谱');
            return;
        }
        
        if (this.isPlayingNotation) {
            return;
        }
        
        try {
            if (!this.audioContext) {
                this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            }
            
            if (this.audioContext.state === 'suspended') {
                await this.audioContext.resume();
            }
            
            this.isPlayingNotation = true;
            this.playNotationBtn.disabled = true;
            this.stopNotationBtn.disabled = false;
            
            // 高亮显示当前播放的音符
            const noteElements = this.notationDisplay.querySelectorAll('.note');
            
            let currentTime = 0;
            
            for (let i = 0; i < this.currentNotation.length; i++) {
                if (!this.isPlayingNotation) break;
                
                const note = this.currentNotation[i];
                const frequency = this.noteToFrequency(note.note, note.octave);
                const duration = note.duration * 0.3; // 每个时长单位0.3秒
                
                // 高亮当前音符
                noteElements.forEach(el => el.classList.remove('playing'));
                if (noteElements[i]) {
                    noteElements[i].classList.add('playing');
                }
                
                // 生成并播放音调
                const buffer = this.generateTone(frequency, duration, this.audioContext);
                const source = this.audioContext.createBufferSource();
                source.buffer = buffer;
                source.connect(this.audioContext.destination);
                source.start(this.audioContext.currentTime + currentTime);
                
                currentTime += duration;
            }
            
            // 播放完成后重置状态
            this.playbackTimeout = setTimeout(() => {
                this.stopNotationPlayback();
            }, currentTime * 1000 + 100);
            
        } catch (error) {
            console.error('播放简谱时出错:', error);
            alert('播放失败: ' + error.message);
            this.stopNotationPlayback();
        }
    }
    
    // 停止播放简谱
    stopNotationPlayback() {
        this.isPlayingNotation = false;
        this.playNotationBtn.disabled = false;
        this.stopNotationBtn.disabled = true;
        
        if (this.playbackTimeout) {
            clearTimeout(this.playbackTimeout);
            this.playbackTimeout = null;
        }
        
        // 移除所有高亮
        const noteElements = this.notationDisplay.querySelectorAll('.note');
        noteElements.forEach(el => el.classList.remove('playing'));
    }
    
    downloadNotation() {
        const notation = Array.from(this.notationDisplay.querySelectorAll('.note'))
            .map(note => note.textContent.trim())
            .join('\n');
        
        const blob = new Blob([notation], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'notation.txt';
        a.click();
        URL.revokeObjectURL(url);
    }
    
    reset() {
        this.recordedAudio = null;
        this.audioChunks = [];
        this.isRecording = false;
        
        this.recordBtn.disabled = false;
        this.stopBtn.disabled = true;
        this.playBtn.disabled = true;
        this.processBtn.disabled = true;
        this.playNotationBtn.disabled = true;
        this.stopNotationBtn.disabled = true;
        
        this.statusText.textContent = '准备录音';
        this.timer.textContent = '00:00';
        this.recordingIndicator.classList.remove('recording');
        
        this.audioFile.value = '';
        this.resultSection.style.display = 'none';
        this.loadingSection.style.display = 'none';
        
        // 停止简谱播放
        this.stopNotationPlayback();
        this.currentNotation = null;
        
        this.stopTimer();
        this.stopVisualization();
    }
}

// 初始化应用
document.addEventListener('DOMContentLoaded', () => {
    new HummingToNotation();
});