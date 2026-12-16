use super::*;

fn u16_at(wav: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([wav[at], wav[at + 1]])
}
fn u32_at(wav: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([wav[at], wav[at + 1], wav[at + 2], wav[at + 3]])
}

#[test]
fn a_second_of_48k_stereo_becomes_a_second_of_16k_mono_16_bit() {
    let mut clip = Clip::new(usize::MAX);
    clip.push(&vec![0.25; 48_000 * 2], 2);
    let wav = clip.wav();
    assert_eq!(&wav[0..4], b"RIFF");
    assert_eq!(&wav[8..12], b"WAVE");
    assert_eq!(u16_at(&wav, 22), 1);
    assert_eq!(u32_at(&wav, 24), 16_000);
    assert_eq!(u16_at(&wav, 34), 16);
    assert_eq!(u32_at(&wav, 40), 32_000);
    assert_eq!(wav.len(), 44 + 32_000);
}

#[test]
fn it_does_not_matter_how_the_samples_are_split_up() {
    let samples: Vec<f32> = (0..4801).map(|i| (i as f32 / 100.0).sin()).collect();
    let mut whole = Clip::new(usize::MAX);
    whole.push(&samples, 1);
    let mut parts = Clip::new(usize::MAX);
    for chunk in samples.chunks(7) {
        parts.push(chunk, 1);
    }
    assert_eq!(whole.wav(), parts.wav());
}

#[test]
fn it_stops_taking_audio_at_the_size_limit() {
    let mut clip = Clip::new(44 + 1000);
    assert!(!clip.push(&vec![0.1; 48_000], 1));
    assert_eq!(clip.wav().len(), 44 + 1000);
}

#[test]
fn loud_samples_are_clamped_and_not_wrapped() {
    let mut clip = Clip::new(usize::MAX);
    clip.push(&[9.0, 9.0, 9.0], 1);
    let wav = clip.wav();
    assert_eq!(i16::from_le_bytes([wav[44], wav[45]]), i16::MAX);
}

#[test]
fn discarding_leaves_nothing_to_take() {
    let narrator = Narrator::default();
    narrator.hold_for_test(vec![0.1; 4800]);
    assert!(narrator.wav().is_some());
    narrator.discard();
    assert!(narrator.wav().is_none());
    assert_eq!(narrator.status().phase, Phase::Idle);
}

#[test]
fn a_recording_nobody_is_watching_any_more_is_abandoned() {
    let narrator = Narrator::default();
    let seen = Instant::now();
    narrator.seen_at(seen);
    assert!(!narrator.abandoned(seen + Duration::from_secs(3)));
    assert!(narrator.abandoned(seen + Duration::from_secs(16)));
}

#[test]
fn asking_how_it_is_going_counts_as_watching() {
    let narrator = Narrator::default();
    narrator.seen_at(Instant::now() - Duration::from_secs(60));
    narrator.status();
    assert!(!narrator.abandoned(Instant::now()));
}
