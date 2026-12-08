use super::*;

const ALL: [Cue; 5] = [
    Cue::Start,
    Cue::Pause,
    Cue::Resume,
    Cue::Stop,
    Cue::StillThere,
];

#[test]
fn every_cue_renders_audible_non_clipping_audio() {
    for cue in ALL {
        let samples = render(cue, 48_000);
        assert!(samples.len() > 48_000 / 4, "{cue:?} is too short to notice");
        let peak = samples.iter().fold(0.0_f32, |p, s| p.max(s.abs()));
        assert!(peak > 0.2, "{cue:?} is too quiet (peak {peak})");
        assert!(peak <= PEAK + 1e-3, "{cue:?} exceeds the peak cap ({peak})");
    }
}

#[test]
fn cues_start_and_end_at_silence_so_they_do_not_click() {
    for cue in ALL {
        let samples = render(cue, 44_100);
        assert!(samples.first().is_some_and(|s| s.abs() < 0.01));
        assert!(samples.last().is_some_and(|s| s.abs() < 0.01));
    }
}

#[test]
fn cues_are_distinguishable_from_each_other() {
    let rendered: Vec<Vec<f32>> = ALL.iter().map(|&cue| render(cue, 48_000)).collect();
    for i in 0..rendered.len() {
        for j in (i + 1)..rendered.len() {
            assert_ne!(rendered[i], rendered[j], "{:?} == {:?}", ALL[i], ALL[j]);
        }
    }
}

#[test]
fn length_scales_with_sample_rate() {
    let at_24k = render(Cue::Start, 24_000).len();
    let at_48k = render(Cue::Start, 48_000).len();
    let ratio = at_48k as f32 / at_24k as f32;
    assert!((ratio - 2.0).abs() < 0.05, "ratio {ratio}");
}

#[test]
fn rendering_is_deterministic() {
    assert_eq!(render(Cue::Stop, 48_000), render(Cue::Stop, 48_000));
}
