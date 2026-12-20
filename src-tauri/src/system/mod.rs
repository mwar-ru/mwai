/// Desktop-only Keep-Awake coordinator.
/// Prevents the display from dimming and the computer from sleeping while at least
/// one LLM request is running. Uses a dedicated worker thread on desktop so OS
/// thread-local power locks (e.g. Windows SetThreadExecutionState) stay thread-safe
/// and `KeepAwakeCoordinator` remains `Send + Sync`. No-op on Android.
pub struct KeepAwakeCoordinator {
    enabled: bool,
    active: bool,
    #[cfg(not(target_os = "android"))]
    tx: std::sync::Mutex<std::sync::mpsc::Sender<bool>>,
}

impl KeepAwakeCoordinator {
    pub fn new(enabled: bool) -> Self {
        #[cfg(not(target_os = "android"))]
        let tx = {
            let (sender, receiver) = std::sync::mpsc::channel::<bool>();
            let _ = std::thread::Builder::new()
                .name("mwai-keepawake".to_string())
                .spawn(move || {
                    let mut guard: Option<keepawake::KeepAwake> = None;
                    while let Ok(should_hold) = receiver.recv() {
                        if should_hold && guard.is_none() {
                            if let Ok(handle) = keepawake::Builder::default()
                                .display(true)
                                .idle(true)
                                .sleep(true)
                                .reason("mwai active LLM generation")
                                .app_name("mwai")
                                .create()
                            {
                                guard = Some(handle);
                            }
                        } else if !should_hold && guard.is_some() {
                            guard = None;
                        }
                    }
                });
            std::sync::Mutex::new(sender)
        };

        Self {
            enabled,
            active: false,
            #[cfg(not(target_os = "android"))]
            tx,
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
        if self.active == should_hold {
            return;
        }
        if let Ok(sender) = self.tx.lock() {
            if sender.send(should_hold).is_ok() {
                self.active = should_hold;
            }
        }
    }

    #[cfg(target_os = "android")]
    fn apply_lock(&mut self, _should_hold: bool) {
        self.active = false;
    }
}
