use super::*;

fn tone(level: f32, blocks: usize) -> Vec<f32> {
    vec![level; BLOCK * blocks]
}

#[test]
fn two_voices_are_summed_and_each_has_its_own_volume() {
    let mut p = Playout::new();
    p.push("amy", &tone(0.2, 3));
    p.push("bob", &tone(0.1, 3));
    p.set_gain("bob", 0.5);
    let block = p.next_block();
    assert!((block[0] - (0.2 + 0.05)).abs() < 1e-6);
}

#[test]
fn a_volume_set_before_the_person_speaks_applies_when_they_do() {
    let mut p = Playout::new();
    p.set_gain("amy", 0.0);
    p.push("amy", &tone(0.5, 3));
    assert!(p.next_block().iter().all(|s| *s == 0.0));
    assert_eq!(p.gain("amy"), 0.0);
}

#[test]
fn gain_is_clamped_to_the_range() {
    let mut p = Playout::new();
    p.set_gain("amy", 9.0);
    assert_eq!(p.gain("amy"), MAX_PLAYER_GAIN);
    p.set_gain("amy", -1.0);
    assert_eq!(p.gain("amy"), 0.0);
}

#[test]
fn a_trickle_waits_for_its_pre_roll_and_a_dry_stream_waits_again() {
    let mut p = Playout::new();
    p.push("amy", &tone(0.3, 1)); // below pre-roll
    assert!(p.next_block().iter().all(|s| *s == 0.0));
    p.push("amy", &tone(0.3, 1)); // now two blocks
    assert!(p.next_block()[0] > 0.0);
    assert!(p.next_block()[0] > 0.0);
    assert!(
        p.next_block().iter().all(|s| *s == 0.0),
        "dry: silence, not a stale tail"
    );
    p.push("amy", &tone(0.3, 1));
    assert!(
        p.next_block().iter().all(|s| *s == 0.0),
        "one block is below pre-roll again"
    );
}

#[test]
fn a_stalled_output_cannot_make_a_stream_grow_without_bound() {
    let mut p = Playout::new();
    for _ in 0..1_000 {
        p.push("amy", &tone(0.1, 1));
    }
    assert!(p.streams["amy"].buffered.len() <= MAX_BUFFERED);
}

#[test]
fn the_mix_never_exceeds_full_scale_however_many_loud_voices() {
    let mut p = Playout::new();
    for who in ["a", "b", "c", "d", "e"] {
        p.set_gain(who, 2.0);
        p.push(who, &tone(0.9, 3));
    }
    let block = p.next_block();
    assert!(block.iter().all(|s| s.abs() <= 1.0));
    assert!(
        block[0] > 0.95,
        "still loud, just not clipped: {}",
        block[0]
    );
}

#[test]
fn quiet_audio_passes_through_untouched() {
    let mut p = Playout::new();
    p.push("amy", &tone(0.3, 3));
    assert_eq!(p.next_block()[0], 0.3);
}

#[test]
fn master_scales_everything_and_remove_forgets_a_person() {
    let mut p = Playout::new();
    p.push("amy", &tone(0.4, 3));
    p.set_master(0.5);
    assert!((p.next_block()[0] - 0.2).abs() < 1e-6);
    p.remove("amy");
    assert_eq!(p.stream_count(), 0);
    assert!(p.next_block().iter().all(|s| *s == 0.0));
}

#[test]
fn clearing_audio_keeps_the_volume() {
    let mut p = Playout::new();
    p.set_gain("amy", 0.7);
    p.push("amy", &tone(0.4, 3));
    p.clear_audio("amy");
    assert!(p.next_block().iter().all(|s| *s == 0.0));
    assert_eq!(p.gain("amy"), 0.7);
}
