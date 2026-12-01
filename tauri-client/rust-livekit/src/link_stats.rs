//! A player's link quality, boiled down from WebRTC's statistics for the DM's connection screen.

use livekit::webrtc::stats::{IceCandidatePairState, RtcStats};

/// Round-trip time, jitter and loss for one player's voice link.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LinkStats {
    pub rtt_ms: f64,
    pub jitter_ms: f64,
    /// 0–100.
    pub packet_loss_pct: f64,
}

/// Summarises publisher-side statistics (our audio going out). The server's report on what it
/// received (`RemoteInboundRtp`, audio) carries all three numbers; until that first report arrives
/// the ICE pair's round-trip time is better than nothing, with jitter and loss as zero. `None`
/// when there is nothing yet (just connected).
pub fn summarise(stats: &[RtcStats]) -> Option<LinkStats> {
    let remote = stats.iter().find_map(|s| match s {
        RtcStats::RemoteInboundRtp(r) if r.stream.kind == "audio" => Some(LinkStats {
            rtt_ms: r.remote_inbound.round_trip_time * 1000.0,
            jitter_ms: r.received.jitter * 1000.0,
            packet_loss_pct: (r.remote_inbound.fraction_lost * 100.0).clamp(0.0, 100.0),
        }),
        _ => None,
    });
    remote.or_else(|| {
        stats.iter().find_map(|s| match s {
            RtcStats::CandidatePair(p)
                if p.candidate_pair.nominated
                    || p.candidate_pair.state == Some(IceCandidatePairState::Succeeded) =>
            {
                Some(LinkStats {
                    rtt_ms: p.candidate_pair.current_round_trip_time * 1000.0,
                    jitter_ms: 0.0,
                    packet_loss_pct: 0.0,
                })
            }
            _ => None,
        })
    })
}

#[cfg(test)]
#[path = "../test/link_stats.rs"]
mod tests;
