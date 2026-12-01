use super::*;

/// A mono 16-bit PCM WAV of `samples` at `rate`.
fn wav(samples: &[i16], rate: u32) -> Vec<u8> {
    let data_len = (samples.len() * 2) as u32;
    let mut out = Vec::new();
    out.extend(b"RIFF");
    out.extend((36 + data_len).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend(1u16.to_le_bytes()); // PCM
    out.extend(1u16.to_le_bytes()); // mono
    out.extend(rate.to_le_bytes());
    out.extend((rate * 2).to_le_bytes());
    out.extend(2u16.to_le_bytes());
    out.extend(16u16.to_le_bytes());
    out.extend(b"data");
    out.extend(data_len.to_le_bytes());
    for s in samples {
        out.extend(s.to_le_bytes());
    }
    out
}

#[test]
fn a_wav_decodes_to_mono_floats() {
    let decoded = decode_to_mono(wav(&[0, 16384, -16384, 32767], 48_000), 48_000).unwrap();
    assert_eq!(decoded.len(), 4);
    assert!((decoded[1] - 0.5).abs() < 0.01);
    assert!((decoded[2] + 0.5).abs() < 0.01);
}

#[test]
fn decoding_resamples_to_the_device_rate() {
    let decoded = decode_to_mono(wav(&[1000; 480], 24_000), 48_000).unwrap();
    assert!((decoded.len() as i64 - 960).abs() <= 2, "{}", decoded.len());
}

#[test]
fn garbage_is_an_error_not_a_panic() {
    assert!(decode_to_mono(vec![1, 2, 3, 4, 5, 6, 7, 8], 48_000).is_err());
    assert!(decode_to_mono(Vec::new(), 48_000).is_err());
}

#[test]
fn linear_resampling_changes_length_by_the_ratio() {
    let up = resample_linear(&[0.0, 1.0, 0.0, 1.0], 1, 2);
    assert_eq!(up.len(), 8);
    let same = resample_linear(&[0.3, 0.4], 44_100, 44_100);
    assert_eq!(same, vec![0.3, 0.4]);
}
