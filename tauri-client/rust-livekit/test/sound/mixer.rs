use super::*;

fn clip(values: &[f32]) -> Arc<Vec<f32>> {
    Arc::new(values.to_vec())
}

#[test]
fn the_stinger_and_scene_levels_apply_live_to_what_is_already_playing() {
    let mut mixer = Mixer::new();
    mixer.play_in("rain", clip(&[0.4]), true, 1.0, true);
    mixer.play_in("door", clip(&[0.4]), true, 1.0, false);
    let mut out = [0.0; 1];
    mixer.set_levels(1.0, 0.0); // the scene is turned right down while it plays
    mixer.fill(&mut out);
    assert_eq!(out, [0.4]);
    mixer.set_levels(0.5, 1.0);
    mixer.fill(&mut out);
    assert!((out[0] - 0.6).abs() < 1e-6);
}

#[test]
fn a_one_shot_plays_once_and_then_the_mixer_is_idle() {
    let mut mixer = Mixer::new();
    mixer.play("a", clip(&[0.5, 0.25]), false, 1.0);
    let mut out = [9.0; 4];
    mixer.fill(&mut out);
    assert_eq!(out, [0.5, 0.25, 0.0, 0.0]);
    assert!(mixer.is_idle());
}

#[test]
fn a_loop_wraps_until_stopped() {
    let mut mixer = Mixer::new();
    mixer.play("rain", clip(&[0.1, 0.2]), true, 1.0);
    let mut out = [0.0; 5];
    mixer.fill(&mut out);
    assert_eq!(out, [0.1, 0.2, 0.1, 0.2, 0.1]);
    assert!(!mixer.is_idle());
    mixer.stop("rain");
    assert!(mixer.is_idle());
}

#[test]
fn voices_sum_and_gains_multiply() {
    let mut mixer = Mixer::new();
    mixer.play("a", clip(&[0.2]), false, 1.0);
    mixer.play("b", clip(&[0.2]), false, 0.5);
    mixer.set_master(0.5);
    let mut out = [0.0; 1];
    mixer.fill(&mut out);
    assert!((out[0] - 0.15).abs() < 1e-6, "{}", out[0]);
}

#[test]
fn loud_sums_are_limited_not_wrapped() {
    let mut mixer = Mixer::new();
    mixer.play("a", clip(&[0.9]), false, 1.0);
    mixer.play("b", clip(&[0.9]), false, 1.0);
    let mut out = [0.0; 1];
    mixer.fill(&mut out);
    assert_eq!(out[0], 1.0);
}

#[test]
fn master_is_bounded_and_zero_silences() {
    let mut mixer = Mixer::new();
    mixer.play("a", clip(&[0.5; 2]), false, 1.0);
    mixer.set_master(0.0);
    let mut out = [1.0; 2];
    mixer.fill(&mut out);
    assert_eq!(out, [0.0, 0.0]);
    mixer.set_master(99.0);
    mixer.play("b", clip(&[0.4]), false, 1.0);
    mixer.fill(&mut out);
    assert!((out[0] - 0.8).abs() < 1e-6, "clamped to 2x: {}", out[0]);
}

#[test]
fn replaying_an_id_replaces_it_and_empty_clips_are_ignored() {
    let mut mixer = Mixer::new();
    mixer.play("a", clip(&[0.1]), true, 1.0);
    mixer.play("a", clip(&[0.3]), true, 1.0);
    assert_eq!(mixer.voice_count(), 1);
    mixer.play("e", clip(&[]), true, 1.0);
    assert_eq!(mixer.voice_count(), 1);
    mixer.stop_all();
    assert!(mixer.is_idle());
}
