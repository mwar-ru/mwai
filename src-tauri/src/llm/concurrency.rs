use crate::app_state::ProviderConfig;
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct ActiveRequestSlot {
    pub request_id: String,
    pub provider_id: String,
    pub model: String,
    pub scope_id: String,
}

#[derive(Debug, Default)]
pub struct ConcurrencyManager {
    active: HashMap<String, ActiveRequestSlot>,
}

impl ConcurrencyManager {
    pub fn new() -> Self {
        Self {
            active: HashMap::new(),
        }
    }

    pub fn total_active(&self) -> usize {
        self.active.len()
    }

    pub fn active_for_provider(&self, provider_id: &str) -> usize {
        self.active
            .values()
            .filter(|slot| slot.provider_id == provider_id)
            .count()
    }

    /// Evaluates whether a provider can accept another concurrent request.
    /// By default local/non-online providers allow parallel requests unless disabled;
    /// if `allow_parallel == false` or `max_concurrent <= 1`, the provider locks across
    /// all chats and projects until its active request completes.
    pub fn can_acquire(&self, provider: &ProviderConfig) -> Result<(), String> {
        let current = self.active_for_provider(&provider.id);
        let effective_limit = if !provider.allow_parallel {
            1
        } else {
            provider.max_concurrent.max(1)
        };

        if current >= effective_limit {
            return Err(format!(
                "Провайдер '{}' занят ({}/{}) — дождитесь завершения активного ответа или выберите другого провайдера.",
                provider.name, current, effective_limit
            ));
        }
        Ok(())
    }

    pub fn acquire(
        &mut self,
        provider: &ProviderConfig,
        request_id: String,
        model: String,
        scope_id: String,
    ) -> Result<(), String> {
        self.can_acquire(provider)?;
        self.active.insert(
            request_id.clone(),
            ActiveRequestSlot {
                request_id,
                provider_id: provider.id.clone(),
                model,
                scope_id,
            },
        );
        Ok(())
    }

    pub fn release(&mut self, request_id: &str) -> Option<ActiveRequestSlot> {
        self.active.remove(request_id)
    }
}
