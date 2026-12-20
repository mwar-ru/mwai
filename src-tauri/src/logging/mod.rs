pub fn init_tracing() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter("mwai=info")
        .try_init();
}
