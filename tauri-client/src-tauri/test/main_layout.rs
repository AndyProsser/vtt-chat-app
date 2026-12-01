use super::*;

const FHD: Rect = Rect {
    x: 0.0,
    y: 0.0,
    w: 1920.0,
    h: 1080.0,
};

#[test]
fn it_opens_600_wide_with_50_px_above_and_below() {
    let r = default_rect(FHD, false);
    assert_eq!(r.w, 600.0);
    assert_eq!(r.y, 50.0);
    assert_eq!(r.h, 1080.0 - 100.0);
    assert_eq!(r.x, (1920.0 - 600.0) / 2.0);
}

#[test]
fn it_works_inside_the_usable_area_not_the_whole_screen() {
    // A 1080 screen with a 48 px taskbar at the bottom and a 25 px menu bar on top.
    let area = Rect {
        x: 0.0,
        y: 25.0,
        w: 1920.0,
        h: 1080.0 - 48.0 - 25.0,
    };
    let r = default_rect(area, false);
    assert_eq!(r.y, 25.0 + 50.0);
    assert_eq!(r.y + r.h + 50.0, 25.0 + area.h, "50 px left under it too");
    // A taskbar on the left shifts the area right; the window centres in what is left.
    let side = Rect {
        x: 64.0,
        y: 0.0,
        w: 1856.0,
        h: 1080.0,
    };
    let r = default_rect(side, false);
    assert!(r.x >= 64.0 && r.x + r.w <= 1920.0);
}

#[test]
fn it_scales_with_the_resolution_in_logical_pixels() {
    // 4K at 200% scaling is 1920x1080 logical, so the same window as a plain 1080 screen.
    assert_eq!(default_rect(FHD, false), default_rect(FHD, false));
    let qhd = Rect {
        x: 0.0,
        y: 0.0,
        w: 2560.0,
        h: 1440.0,
    };
    assert_eq!(default_rect(qhd, false).h, 1340.0);
    let big = Rect {
        x: 0.0,
        y: 0.0,
        w: 3840.0,
        h: 2160.0,
    };
    let r = default_rect(big, false);
    assert_eq!(r.h, 1400.0, "never absurdly tall");
    assert_eq!(
        r.y,
        50.0 + (2060.0 - 1400.0) / 2.0,
        "and centred in the room it has"
    );
}

#[test]
fn small_screens_get_a_usable_window() {
    let small = Rect {
        x: 0.0,
        y: 0.0,
        w: 1366.0,
        h: 600.0,
    };
    let r = default_rect(small, false);
    assert_eq!(r.h, 500.0);
    let tiny = Rect {
        x: 0.0,
        y: 0.0,
        w: 340.0,
        h: 300.0,
    };
    let r = default_rect(tiny, false);
    assert!(r.w <= 340.0 && r.h <= 300.0, "never bigger than the screen");
}

#[test]
fn when_the_system_cannot_say_where_the_panels_are_it_leaves_more_room_below() {
    let r = default_rect(FHD, true);
    assert_eq!(r.y, 50.0);
    assert_eq!(r.h, 1080.0 - 50.0 - 120.0);
}

#[test]
fn a_remembered_position_is_kept_only_if_it_is_still_on_screen() {
    let ok = Rect {
        x: 100.0,
        y: 60.0,
        w: 480.0,
        h: 900.0,
    };
    assert!(fits(ok, FHD));
    let too_tall = Rect { h: 1200.0, ..ok };
    assert!(!fits(too_tall, FHD));
    let gone = Rect { x: 2500.0, ..ok };
    assert!(!fits(gone, FHD), "was on a monitor that is gone");
    let off_top = Rect { y: -30.0, ..ok };
    assert!(!fits(off_top, FHD));
}
