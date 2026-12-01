use super::*;

#[test]
fn muted_opens_nothing_for_every_voice() {
    for v in Voice::ALL {
        assert_eq!(
            plan(true, v),
            Plan {
                platform_mic: false,
                fx_mic: false
            },
            "{v:?}"
        );
    }
}

#[test]
fn normal_uses_the_platform_path_and_effects_use_ours_never_both() {
    assert_eq!(
        plan(false, Voice::Normal),
        Plan {
            platform_mic: true,
            fx_mic: false
        }
    );
    for v in [Voice::Giant, Voice::Imp, Voice::Robot, Voice::Demon] {
        let p = plan(false, v);
        assert!(p.fx_mic && !p.platform_mic, "{v:?}");
    }
}
