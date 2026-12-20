/// Desktop-only Keep-Awake coordinator.
/// Prevents the display from dimming and the computer from sleeping while at least
/// one LLM request is running. Intentionally compiled as a no-op on Android.
pub struct KeepAwakeCoordinator {
    enabled: bool,
    active: bool,
    #[cfg(not(target_os = "android"))]
    guard: Option<keepawake::KeepAwake>,
}

impl KeepAwakeCoordinator {
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled,
            active: false,
            #[cfg(not(target_os = "android"))]
            guard: None,
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled
    }

    pub fn is_active(&self) -> bool {
        self.active
    }

    pub fn set_enabled(&mut self, enabled: bool, active_requests: usize) {
        self.enabled = enabled;
        self.sync(active_requests);
    }

    pub fn sync(&mut self, active_requests: usize) {
        let should_hold = self.enabled && active_requests > 0;
        self.apply_lock(should_hold);
    }

    #[cfg(not(target_os = "android"))]
    fn apply_lock(&mut self, should_hold: bool) {
        if should_hold && self.guard.is_none() {
            let built = keepawake::Builder::default()
                .display(true)
                .idle(true)
                .sleep(true)
                .reason("mwai active LLM generation")
                .app_name("mwai")
                .create();
            if let Ok(handle) = built {
                self.guard = Some(handle);
                self.active = true;
            }
        } else if !should_hold && self.guard.is_some() {
            self.guard = None;
            self.active = false;
        }
    }

    #[cfg(target_os = "android")]
    fn apply_lock(&mut self, _should_hold: bool) {
        self.active = false;
    }
}
