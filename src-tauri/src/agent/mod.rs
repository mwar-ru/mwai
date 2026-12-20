use crate::app_state::AgentPolicy;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GuardrailTrigger {
    TruncatedToolCall,
    IntentNudge,
    HallucinationGuard,
    SelfCheckGuard,
    ReasoningLoopDetector,
    StreamErrorRetry,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentStepRecord {
    pub step_number: u32,
    pub issue_label: Option<String>,
    pub system_trigger: Option<String>,
    pub in_context: bool,
}

/// Enforces `Auto` / `Plan` / `Build` policy rules:
/// in `Plan` mode, mutating file, git write, and shell commands are strictly blocked.
pub fn is_tool_allowed(policy: AgentPolicy, tool_name: &str) -> bool {
    if policy != AgentPolicy::Plan {
        return true;
    }

    !matches!(
        tool_name,
        "project_write_file"
            | "project_edit_file"
            | "project_delete_file"
            | "project_run_command"
            | "git_commit"
            | "git_push"
            | "git_restore"
            | "git_repair_state"
    )
}
