use super::*;
use livekit::webrtc::stats::{CandidatePairStats, RemoteInboundRtpStats};

fn remote(kind: &str, rtt: f64, jitter: f64, lost: f64) -> RtcStats {
    let mut r = RemoteInboundRtpStats::default();
    r.stream.kind = kind.into();
    r.remote_inbound.round_trip_time = rtt;
    r.received.jitter = jitter;
    r.remote_inbound.fraction_lost = lost;
    RtcStats::RemoteInboundRtp(r)
}

fn pair(nominated: bool, rtt: f64) -> RtcStats {
    let mut p = CandidatePairStats::default();
    p.candidate_pair.nominated = nominated;
    p.candidate_pair.current_round_trip_time = rtt;
    RtcStats::CandidatePair(p)
}

#[test]
fn reads_rtt_jitter_and_loss_from_the_servers_report_in_ms_and_percent() {
    let s = summarise(&[remote("audio", 0.042, 0.005, 0.015)]).unwrap();
    assert!((s.rtt_ms - 42.0).abs() < 1e-9);
    assert!((s.jitter_ms - 5.0).abs() < 1e-9);
    assert!((s.packet_loss_pct - 1.5).abs() < 1e-9);
}

#[test]
fn ignores_a_video_report_and_falls_back_to_the_ice_pair() {
    let s = summarise(&[remote("video", 0.9, 0.9, 0.9), pair(true, 0.03)]).unwrap();
    assert!((s.rtt_ms - 30.0).abs() < 1e-9);
    assert_eq!((s.jitter_ms, s.packet_loss_pct), (0.0, 0.0));
}

#[test]
fn prefers_the_servers_report_over_the_pair() {
    let s = summarise(&[pair(true, 0.5), remote("audio", 0.01, 0.0, 0.0)]).unwrap();
    assert!((s.rtt_ms - 10.0).abs() < 1e-9);
}

#[test]
fn is_none_with_nothing_usable_and_clamps_loss() {
    assert_eq!(summarise(&[]), None);
    assert_eq!(summarise(&[pair(false, 0.1)]), None);
    assert_eq!(
        summarise(&[remote("audio", 0.0, 0.0, 4.0)])
            .unwrap()
            .packet_loss_pct,
        100.0
    );
}
