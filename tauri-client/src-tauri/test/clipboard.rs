use super::*;

#[test]
fn rgba_becomes_a_png_of_the_same_size() {
    let rgba: Vec<u8> = (0..2 * 3)
        .flat_map(|i| [i as u8 * 10, 0, 255, 255])
        .collect();
    let b64 = rgba_to_png_base64(2, 3, &rgba).unwrap();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .unwrap();
    assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
    let decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    let reader = decoder.read_info().unwrap();
    assert_eq!((reader.info().width, reader.info().height), (2, 3));
}

#[test]
fn a_size_that_does_not_match_the_pixels_is_refused() {
    assert!(rgba_to_png_base64(2, 2, &[0; 7]).is_err());
    assert!(rgba_to_png_base64(0, 0, &[1]).is_err());
}
