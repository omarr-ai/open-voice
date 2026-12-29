//! Native microphone capture with bounded recording time and a 16 kHz mono WAV output.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::Serialize;
use std::{
    io::Cursor,
    sync::{Arc, Mutex, mpsc},
    thread,
    time::{Duration, Instant},
};
use tauri::Emitter;

pub struct CapturedAudio {
    pub wav: Vec<u8>,
    pub seconds: f64,
}
pub struct Capture {
    stop: mpsc::Sender<CaptureControl>,
    result: mpsc::Receiver<Result<CapturedAudio, String>>,
}

enum CaptureControl {
    Finish,
    Cancel,
    Failed,
}

#[derive(Clone, Serialize)]
pub struct VoiceLevel {
    pub level: f32,
    pub low: f32,
    pub mid: f32,
    pub high: f32,
    pub centroid: f32,
}

impl Capture {
    pub fn start(app: tauri::AppHandle) -> Result<Self, String> {
        let (stop, stop_rx) = mpsc::channel();
        let (result_tx, result) = mpsc::channel();
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        thread::spawn(move || {
            let outcome = capture_worker(app, stop_rx, ready_tx);
            let _ = result_tx.send(outcome);
        });
        ready_rx
            .recv_timeout(Duration::from_secs(8))
            .map_err(|_| "The microphone did not respond in time.")??;
        Ok(Self { stop, result })
    }

    pub fn finish(self) -> Result<CapturedAudio, String> {
        let _ = self.stop.send(CaptureControl::Finish);
        self.result
            .recv_timeout(Duration::from_secs(30))
            .map_err(|_| "Could not finish the recording.")?
    }

    pub fn cancel(self) {
        let _ = self.stop.send(CaptureControl::Cancel);
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        let _ = self.stop.send(CaptureControl::Cancel);
    }
}

fn capture_worker(
    app: tauri::AppHandle,
    stop: mpsc::Receiver<CaptureControl>,
    ready: mpsc::SyncSender<Result<(), String>>,
) -> Result<CapturedAudio, String> {
    let setup = || -> Result<_, String> {
        let device = cpal::default_host()
            .default_input_device()
            .ok_or("No microphone found. Connect one and try again.")?;
        let supported = device
            .default_input_config()
            .map_err(|_| "Could not read microphone settings.")?;
        Ok((device, supported))
    };
    let (device, supported) = match setup() {
        Ok(value) => value,
        Err(error) => {
            let _ = ready.send(Err(error.clone()));
            return Err(error);
        }
    };
    let rate = supported.sample_rate().0;
    let channels = supported.channels() as usize;
    let samples = Arc::new(Mutex::new(Vec::<f32>::with_capacity(rate as usize * 5)));
    let (meter_tx, meter_rx) = mpsc::sync_channel(2);
    let (failure_tx, failure_rx) = mpsc::channel();
    let config: cpal::StreamConfig = supported.clone().into();
    let stream = match supported.sample_format() {
        cpal::SampleFormat::F32 => build_stream::<f32>(
            &device,
            &config,
            samples.clone(),
            channels,
            rate,
            meter_tx.clone(),
            failure_tx.clone(),
        ),
        cpal::SampleFormat::I16 => build_stream::<i16>(
            &device,
            &config,
            samples.clone(),
            channels,
            rate,
            meter_tx.clone(),
            failure_tx.clone(),
        ),
        cpal::SampleFormat::U16 => build_stream::<u16>(
            &device,
            &config,
            samples.clone(),
            channels,
            rate,
            meter_tx,
            failure_tx,
        ),
        _ => Err("This microphone uses an unsupported sample format.".into()),
    };
    let stream = match stream {
        Ok(stream) => stream,
        Err(error) => {
            let _ = ready.send(Err(error.clone()));
            return Err(error);
        }
    };
    if stream.play().is_err() {
        let message = "Microphone access failed. Allow Open Voice to use the microphone in your system privacy settings.".to_string();
        let _ = ready.send(Err(message.clone()));
        return Err(message);
    }
    let _ = ready.send(Ok(()));
    let started = Instant::now();
    let cancelled = loop {
        if let Ok(CaptureControl::Failed) = failure_rx.try_recv() {
            let _ = app.emit_to(
                "main",
                "capture-error",
                "The microphone disconnected. Recording has stopped.",
            );
            break false;
        }
        match stop.recv_timeout(Duration::from_millis(8)) {
            Ok(CaptureControl::Finish) => break false,
            Ok(CaptureControl::Cancel) | Err(mpsc::RecvTimeoutError::Disconnected) => break true,
            Ok(CaptureControl::Failed) => break false,
            Err(mpsc::RecvTimeoutError::Timeout) => (),
        }
        while let Ok(meter) = meter_rx.try_recv() {
            #[cfg(feature = "diagnostics")]
            crate::diagnostics::voice_level(&app, meter.level);
            let _ = app.emit("voice-level", meter);
        }
        if started.elapsed() >= Duration::from_secs(600) {
            let _ = app.emit_to("main", "capture-limit", ());
            break false;
        }
    };
    drop(stream);
    if cancelled {
        return Err("Recording cancelled.".into());
    }
    let captured = samples
        .lock()
        .map_err(|_| "Recording capture was interrupted.")?;
    if captured.len() < (rate / 10) as usize {
        return Err("The recording is too short. Hold the shortcut while speaking.".into());
    }
    let seconds = captured.len() as f64 / rate as f64;
    Ok(CapturedAudio {
        wav: encode_wav(&captured, rate)?,
        seconds,
    })
}

fn build_stream<T>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    samples: Arc<Mutex<Vec<f32>>>,
    channels: usize,
    rate: u32,
    meter: mpsc::SyncSender<VoiceLevel>,
    failure: mpsc::Sender<CaptureControl>,
) -> Result<cpal::Stream, String>
where
    T: cpal::SizedSample,
    f32: cpal::FromSample<T>,
{
    let mut last_event = Instant::now();
    device
        .build_input_stream(
            config,
            move |input: &[T], _| {
                let Ok(mut output) = samples.lock() else {
                    return;
                };
                let start = output.len();
                let remaining = (rate as usize * 600).saturating_sub(start);
                for frame in input.chunks(channels).take(remaining) {
                    output.push(
                        frame
                            .iter()
                            .map(|sample| <f32 as cpal::Sample>::from_sample(*sample))
                            .sum::<f32>()
                            / channels as f32,
                    );
                }
                if last_event.elapsed() >= Duration::from_millis(32) && output.len() > start {
                    let frame = &output[start..];
                    let rms = (frame.iter().map(|sample| sample * sample).sum::<f32>()
                        / frame.len() as f32)
                        .sqrt();
                    let difference = frame
                        .windows(2)
                        .map(|pair| (pair[1] - pair[0]).abs())
                        .sum::<f32>()
                        / frame.len() as f32;
                    let level = (rms * 5.0).clamp(0.0, 1.0);
                    let high = (difference * 4.0).clamp(0.0, 1.0);
                    let signal = VoiceLevel {
                        level,
                        low: level * 0.7,
                        mid: level * 0.9,
                        high,
                        centroid: (0.25 + high * 0.5).clamp(0.0, 1.0),
                    };
                    drop(output);
                    let _ = meter.try_send(signal);
                    last_event = Instant::now();
                }
            },
            move |_| {
                let _ = failure.send(CaptureControl::Failed);
            },
            None,
        )
        .map_err(|_| "Could not open the microphone. Check system microphone permissions.".into())
}

/// Windowed-sinc low-pass resampling prevents aliasing when converting device audio.
pub fn encode_wav(input: &[f32], source_rate: u32) -> Result<Vec<u8>, String> {
    if source_rate == 0 {
        return Err("Invalid microphone sample rate.".into());
    }
    let mut cursor = Cursor::new(Vec::new());
    {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 16000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::new(&mut cursor, spec)
            .map_err(|_| "Could not encode recording audio.")?;
        let count = (input.len() as f64 * 16000.0 / source_rate as f64) as usize;
        let cutoff = (16000.0 / source_rate as f64).min(1.0) * 0.9;
        for index in 0..count {
            let position = index as f64 * source_rate as f64 / 16000.0;
            let center = position.floor() as isize;
            let mut value = 0.0;
            let mut weight_sum = 0.0;
            for offset in -16..=16 {
                let sample_index = center + offset;
                if sample_index < 0 || sample_index >= input.len() as isize {
                    continue;
                }
                let distance = position - sample_index as f64;
                let x = std::f64::consts::PI * distance * cutoff;
                let sinc = if x.abs() < 1e-8 { 1.0 } else { x.sin() / x };
                let window = 0.5 + 0.5 * (std::f64::consts::PI * distance / 17.0).cos();
                let weight = sinc * window * cutoff;
                value += input[sample_index as usize] as f64 * weight;
                weight_sum += weight;
            }
            let sample = (value / weight_sum.max(1e-8)).clamp(-1.0, 1.0);
            writer
                .write_sample((sample * i16::MAX as f64) as i16)
                .map_err(|_| "Could not write recording audio.")?;
        }
        writer
            .finalize()
            .map_err(|_| "Could not finish the recording file.")?;
    }
    Ok(cursor.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn abandoned_and_cancelled_captures_release_the_worker() {
        let (stop, messages) = mpsc::channel();
        let (_, result) = mpsc::channel();
        drop(Capture { stop, result });
        assert!(matches!(messages.try_recv(), Ok(CaptureControl::Cancel)));

        let (stop, messages) = mpsc::channel();
        let (_, result) = mpsc::channel();
        Capture { stop, result }.cancel();
        assert!(matches!(messages.try_recv(), Ok(CaptureControl::Cancel)));
    }

    #[test]
    fn resampling_preserves_speech_and_suppresses_aliasing() {
        fn rms_at(frequency: f32) -> f64 {
            let input: Vec<f32> = (0..44100)
                .map(|index| {
                    (index as f32 * frequency * std::f32::consts::TAU / 44100.0).sin() * 0.5
                })
                .collect();
            let wav = encode_wav(&input, 44100).unwrap();
            let mut reader = hound::WavReader::new(Cursor::new(wav)).unwrap();
            assert_eq!(reader.duration(), 16000);
            let sum: f64 = reader
                .samples::<i16>()
                .map(|sample| (sample.unwrap() as f64 / i16::MAX as f64).powi(2))
                .sum();
            (sum / 16000.0).sqrt()
        }
        let speech_band = rms_at(1000.0);
        let above_nyquist = rms_at(15000.0);
        assert!((0.3..0.4).contains(&speech_band));
        assert!(above_nyquist < speech_band * 0.05);
    }

    #[test]
    fn wav_has_expected_duration_and_format() {
        let input: Vec<f32> = (0..48000)
            .map(|index| (index as f32 * 440.0 * std::f32::consts::TAU / 48000.0).sin() * 0.3)
            .collect();
        let wav = encode_wav(&input, 48000).unwrap();
        let reader = hound::WavReader::new(Cursor::new(wav)).unwrap();
        assert_eq!(reader.spec().channels, 1);
        assert_eq!(reader.spec().sample_rate, 16000);
        assert_eq!(reader.duration(), 16000);
        assert!(encode_wav(&[], 0).is_err());
    }
}
