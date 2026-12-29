//! Inserts the clipboard into the currently focused field without moving focus.

use enigo::{Direction, Enigo, Key, Keyboard, Settings};

#[cfg(target_os = "windows")]
fn shortcut_modifiers_held() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
    };
    [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN]
        .iter()
        .any(|key| {
            // Only the high bit is reliable: it indicates the key's current physical state.
            unsafe { GetAsyncKeyState(i32::from(*key)) < 0 }
        })
}

#[cfg(not(target_os = "windows"))]
fn shortcut_modifiers_held() -> bool {
    false
}

fn wait_until_released(
    mut held: impl FnMut() -> bool,
    mut pause: impl FnMut(),
    attempts: usize,
) -> Result<(), String> {
    for _ in 0..attempts {
        if !held() {
            return Ok(());
        }
        pause();
    }
    if held() {
        Err("Release the shortcut keys before pasting. Your transcript is saved and copied.".into())
    } else {
        Ok(())
    }
}

pub fn wait_for_shortcut_release() -> Result<(), String> {
    wait_until_released(
        shortcut_modifiers_held,
        || std::thread::sleep(std::time::Duration::from_millis(10)),
        200,
    )
}

fn paste_key() -> Key {
    #[cfg(target_os = "windows")]
    {
        Key::V
    }
    #[cfg(not(target_os = "windows"))]
    {
        Key::Unicode('v')
    }
}

pub fn paste_from_clipboard() -> Result<(), String> {
    let mut keyboard = Enigo::new(&Settings::default()).map_err(
        |_| "Could not enable text insertion. On macOS, allow Accessibility access for Open Voice.",
    )?;
    let modifier = if cfg!(target_os = "macos") {
        Key::Meta
    } else {
        Key::Control
    };
    keyboard
        .key(modifier, Direction::Press)
        .map_err(|_| "Could not paste the transcript.")?;
    // A Windows virtual V key works across layouts; a Unicode character may not map in an Arabic layout.
    let pasted = keyboard.key(paste_key(), Direction::Click);
    let released = keyboard.key(modifier, Direction::Release);
    pasted
        .and(released)
        .map_err(|_| "The transcript is copied. Paste it manually in your active app.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn held_shortcut_modifiers_are_given_time_to_release() {
        let mut states = [true, true, false].into_iter();
        let mut pauses = 0;
        assert!(wait_until_released(|| states.next().unwrap_or(false), || pauses += 1, 5).is_ok());
        assert_eq!(pauses, 2);
        assert!(wait_until_released(|| true, || {}, 2).is_err());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_paste_uses_a_layout_independent_virtual_key() {
        assert!(matches!(paste_key(), Key::V));
    }
}
