use std::io;

use crossterm::{
    event::{self, Event, KeyCode, KeyEventKind},
    terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen},
    ExecutableCommand,
};
use ratatui::{
    prelude::*,
    widgets::{Block, Borders, Cell, Clear, List, ListItem, ListState, Paragraph, Row, Table, TableState, Tabs},
};
use uuid::Uuid;

// ---------------------------------------------------------------------------
// Domain-local models (will be replaced with daemon IPC once wired)
// ---------------------------------------------------------------------------

#[derive(Clone)]
struct Agent {
    id: Uuid,
    label: String,
    active: bool,
}

#[derive(Clone)]
struct Policy {
    id: Uuid,
    agent_id: Uuid,
    asset: String,
    per_tx: Option<f64>,
    daily: Option<f64>,
    weekly: Option<f64>,
    manual_min: Option<f64>,
    manual_max: Option<f64>,
}

#[derive(Clone)]
struct Approval {
    id: Uuid,
    agent_label: String,
    asset: String,
    amount: f64,
    recipient: String,
    status: ApprovalStatus,
}

#[derive(Clone, PartialEq)]
enum ApprovalStatus {
    Pending,
    Approved,
    Rejected,
}

// ---------------------------------------------------------------------------
// Application state
// ---------------------------------------------------------------------------

#[derive(PartialEq, Clone, Copy)]
enum Tab {
    Agents,
    Policies,
    Approvals,
}

impl Tab {
    const ALL: [Tab; 3] = [Tab::Agents, Tab::Policies, Tab::Approvals];

    fn index(self) -> usize {
        match self {
            Tab::Agents => 0,
            Tab::Policies => 1,
            Tab::Approvals => 2,
        }
    }

    fn title(self) -> &'static str {
        match self {
            Tab::Agents => "Agents",
            Tab::Policies => "Policies",
            Tab::Approvals => "Approvals",
        }
    }
}

#[derive(PartialEq)]
enum Screen {
    Dashboard,
    AddAgent,
    EditPolicy,
}

/// Which field the cursor is on inside the policy editor.
#[derive(PartialEq, Clone, Copy)]
enum PolicyField {
    Asset,
    PerTx,
    Daily,
    Weekly,
    ManualMin,
    ManualMax,
}

impl PolicyField {
    const ALL: [PolicyField; 6] = [
        PolicyField::Asset,
        PolicyField::PerTx,
        PolicyField::Daily,
        PolicyField::Weekly,
        PolicyField::ManualMin,
        PolicyField::ManualMax,
    ];

    fn index(self) -> usize {
        match self {
            PolicyField::Asset => 0,
            PolicyField::PerTx => 1,
            PolicyField::Daily => 2,
            PolicyField::Weekly => 3,
            PolicyField::ManualMin => 4,
            PolicyField::ManualMax => 5,
        }
    }

    fn label(self) -> &'static str {
        match self {
            PolicyField::Asset => "Asset",
            PolicyField::PerTx => "Per-Tx Limit",
            PolicyField::Daily => "Daily Limit",
            PolicyField::Weekly => "Weekly Limit",
            PolicyField::ManualMin => "Manual Approve Min",
            PolicyField::ManualMax => "Manual Approve Max",
        }
    }
}

const ASSET_OPTIONS: [&str; 3] = ["SOL", "USD1", "USDC"];

struct App {
    wallet_address: String,
    tab: Tab,
    screen: Screen,
    agents: Vec<Agent>,
    policies: Vec<Policy>,
    approvals: Vec<Approval>,
    agent_list_state: ListState,
    policy_list_state: TableState,
    approval_list_state: TableState,
    // Add-agent dialog
    new_agent_name: String,
    // Policy editor state
    edit_policy: PolicyDraft,
    edit_policy_field: PolicyField,
    edit_policy_agent_id: Option<Uuid>,
    editing_policy_id: Option<Uuid>,
    // Status bar message
    status_msg: String,
}

#[derive(Clone)]
struct PolicyDraft {
    asset_index: usize,
    per_tx: String,
    daily: String,
    weekly: String,
    manual_min: String,
    manual_max: String,
}

impl Default for PolicyDraft {
    fn default() -> Self {
        Self {
            asset_index: 0,
            per_tx: String::new(),
            daily: String::new(),
            weekly: String::new(),
            manual_min: String::new(),
            manual_max: String::new(),
        }
    }
}

impl App {
    fn new() -> Self {
        let vault_id = Uuid::new_v4();
        let agent1_id = Uuid::new_v4();
        let agent2_id = Uuid::new_v4();

        // Seed with demo data so the TUI is useful immediately.
        let agents = vec![
            Agent { id: agent1_id, label: "shopping-agent".into(), active: true },
            Agent { id: agent2_id, label: "billing-agent".into(), active: true },
        ];

        let policies = vec![
            Policy {
                id: Uuid::new_v4(),
                agent_id: agent1_id,
                asset: "SOL".into(),
                per_tx: Some(1.0),
                daily: Some(5.0),
                weekly: Some(20.0),
                manual_min: None,
                manual_max: None,
            },
            Policy {
                id: Uuid::new_v4(),
                agent_id: agent1_id,
                asset: "USDC".into(),
                per_tx: Some(50.0),
                daily: Some(200.0),
                weekly: None,
                manual_min: Some(100.0),
                manual_max: Some(500.0),
            },
            Policy {
                id: Uuid::new_v4(),
                agent_id: agent2_id,
                asset: "USD1".into(),
                per_tx: Some(25.0),
                daily: Some(100.0),
                weekly: Some(500.0),
                manual_min: None,
                manual_max: None,
            },
        ];

        let approvals = vec![
            Approval {
                id: Uuid::new_v4(),
                agent_label: "shopping-agent".into(),
                asset: "USDC".into(),
                amount: 120.0,
                recipient: "9xQe..7kPm".into(),
                status: ApprovalStatus::Pending,
            },
            Approval {
                id: Uuid::new_v4(),
                agent_label: "shopping-agent".into(),
                asset: "USDC".into(),
                amount: 350.0,
                recipient: "Hb3x..rT4n".into(),
                status: ApprovalStatus::Pending,
            },
        ];

        let mut agent_list_state = ListState::default();
        agent_list_state.select(Some(0));

        App {
            wallet_address: format!("Vault {}", &vault_id.to_string()[..8]),
            tab: Tab::Agents,
            screen: Screen::Dashboard,
            agents,
            policies,
            approvals,
            agent_list_state,
            policy_list_state: TableState::default(),
            approval_list_state: TableState::default(),
            new_agent_name: String::new(),
            edit_policy: PolicyDraft::default(),
            edit_policy_field: PolicyField::Asset,
            edit_policy_agent_id: None,
            editing_policy_id: None,
            status_msg: "Press Tab to switch sections, ? for help".into(),
        }
    }

    fn selected_agent(&self) -> Option<&Agent> {
        self.agent_list_state.selected().and_then(|i| self.agents.get(i))
    }

    fn policies_for_selected_agent(&self) -> Vec<&Policy> {
        match self.selected_agent() {
            Some(agent) => self.policies.iter().filter(|p| p.agent_id == agent.id).collect(),
            None => vec![],
        }
    }

    fn next_in_list(&mut self) {
        match self.tab {
            Tab::Agents => {
                let len = self.agents.len();
                if len == 0 { return; }
                let i = self.agent_list_state.selected().map_or(0, |i| (i + 1) % len);
                self.agent_list_state.select(Some(i));
                // Reset policy selection when agent changes
                self.policy_list_state.select(None);
            }
            Tab::Policies => {
                let len = self.policies_for_selected_agent().len();
                if len == 0 { return; }
                let i = self.policy_list_state.selected().map_or(0, |i| (i + 1) % len);
                self.policy_list_state.select(Some(i));
            }
            Tab::Approvals => {
                let pending: Vec<_> = self.approvals.iter()
                    .enumerate()
                    .filter(|(_, a)| a.status == ApprovalStatus::Pending)
                    .collect();
                let len = pending.len();
                if len == 0 { return; }
                let cur = self.approval_list_state.selected().unwrap_or(0);
                let next = (cur + 1) % len;
                self.approval_list_state.select(Some(next));
            }
        }
    }

    fn prev_in_list(&mut self) {
        match self.tab {
            Tab::Agents => {
                let len = self.agents.len();
                if len == 0 { return; }
                let i = self.agent_list_state.selected()
                    .map_or(0, |i| if i == 0 { len - 1 } else { i - 1 });
                self.agent_list_state.select(Some(i));
                self.policy_list_state.select(None);
            }
            Tab::Policies => {
                let len = self.policies_for_selected_agent().len();
                if len == 0 { return; }
                let i = self.policy_list_state.selected()
                    .map_or(0, |i| if i == 0 { len - 1 } else { i - 1 });
                self.policy_list_state.select(Some(i));
            }
            Tab::Approvals => {
                let pending: Vec<_> = self.approvals.iter()
                    .enumerate()
                    .filter(|(_, a)| a.status == ApprovalStatus::Pending)
                    .collect();
                let len = pending.len();
                if len == 0 { return; }
                let cur = self.approval_list_state.selected().unwrap_or(0);
                let prev = if cur == 0 { len - 1 } else { cur - 1 };
                self.approval_list_state.select(Some(prev));
            }
        }
    }

    fn delete_selected(&mut self) {
        match self.tab {
            Tab::Agents => {
                if let Some(i) = self.agent_list_state.selected() {
                    if i < self.agents.len() {
                        let agent = self.agents.remove(i);
                        self.policies.retain(|p| p.agent_id != agent.id);
                        self.status_msg = format!("Deleted agent '{}'", agent.label);
                        if !self.agents.is_empty() {
                            self.agent_list_state.select(Some(i.min(self.agents.len() - 1)));
                        } else {
                            self.agent_list_state.select(None);
                        }
                    }
                }
            }
            Tab::Policies => {
                if let Some(agent) = self.selected_agent() {
                    let agent_id = agent.id;
                    let agent_policies: Vec<Uuid> = self.policies.iter()
                        .filter(|p| p.agent_id == agent_id)
                        .map(|p| p.id)
                        .collect();
                    if let Some(i) = self.policy_list_state.selected() {
                        if let Some(&pid) = agent_policies.get(i) {
                            self.policies.retain(|p| p.id != pid);
                            self.status_msg = "Policy deleted".into();
                            let new_len = self.policies.iter().filter(|p| p.agent_id == agent_id).count();
                            if new_len > 0 {
                                self.policy_list_state.select(Some(i.min(new_len - 1)));
                            } else {
                                self.policy_list_state.select(None);
                            }
                        }
                    }
                }
            }
            Tab::Approvals => {
                self.status_msg = "Use Enter to approve/reject".into();
            }
        }
    }

    fn begin_add(&mut self) {
        match self.tab {
            Tab::Agents => {
                self.new_agent_name.clear();
                self.screen = Screen::AddAgent;
            }
            Tab::Policies => {
                if let Some(agent) = self.selected_agent() {
                    self.edit_policy_agent_id = Some(agent.id);
                    self.editing_policy_id = None;
                    self.edit_policy = PolicyDraft::default();
                    self.edit_policy_field = PolicyField::Asset;
                    self.screen = Screen::EditPolicy;
                } else {
                    self.status_msg = "Select an agent first".into();
                }
            }
            Tab::Approvals => {
                self.status_msg = "Cannot add approvals manually".into();
            }
        }
    }

    fn begin_edit_policy(&mut self) {
        if self.tab != Tab::Policies { return; }
        let agent = match self.selected_agent() {
            Some(a) => a.id,
            None => return,
        };
        let agent_policies: Vec<&Policy> = self.policies.iter()
            .filter(|p| p.agent_id == agent)
            .collect();
        let idx = match self.policy_list_state.selected() {
            Some(i) => i,
            None => return,
        };
        let policy = match agent_policies.get(idx) {
            Some(p) => (*p).clone(),
            None => return,
        };
        self.edit_policy_agent_id = Some(agent);
        self.editing_policy_id = Some(policy.id);
        let asset_index = ASSET_OPTIONS.iter().position(|a| *a == policy.asset).unwrap_or(0);
        self.edit_policy = PolicyDraft {
            asset_index,
            per_tx: policy.per_tx.map_or(String::new(), |v| v.to_string()),
            daily: policy.daily.map_or(String::new(), |v| v.to_string()),
            weekly: policy.weekly.map_or(String::new(), |v| v.to_string()),
            manual_min: policy.manual_min.map_or(String::new(), |v| v.to_string()),
            manual_max: policy.manual_max.map_or(String::new(), |v| v.to_string()),
        };
        self.edit_policy_field = PolicyField::Asset;
        self.screen = Screen::EditPolicy;
    }

    fn save_policy(&mut self) {
        let agent_id = match self.edit_policy_agent_id {
            Some(id) => id,
            None => return,
        };
        let asset = ASSET_OPTIONS[self.edit_policy.asset_index].to_string();
        let per_tx: Option<f64> = self.edit_policy.per_tx.parse().ok();
        let daily: Option<f64> = self.edit_policy.daily.parse().ok();
        let weekly: Option<f64> = self.edit_policy.weekly.parse().ok();
        let manual_min: Option<f64> = self.edit_policy.manual_min.parse().ok();
        let manual_max: Option<f64> = self.edit_policy.manual_max.parse().ok();

        if let Some(pid) = self.editing_policy_id {
            // Update existing
            if let Some(p) = self.policies.iter_mut().find(|p| p.id == pid) {
                p.asset = asset;
                p.per_tx = per_tx;
                p.daily = daily;
                p.weekly = weekly;
                p.manual_min = manual_min;
                p.manual_max = manual_max;
            }
            self.status_msg = "Policy updated".into();
        } else {
            // Create new
            self.policies.push(Policy {
                id: Uuid::new_v4(),
                agent_id,
                asset,
                per_tx,
                daily,
                weekly,
                manual_min,
                manual_max,
            });
            self.status_msg = "Policy created".into();
        }
        self.screen = Screen::Dashboard;
    }

    fn handle_approval_action(&mut self, approve: bool) {
        let pending_indices: Vec<usize> = self.approvals.iter()
            .enumerate()
            .filter(|(_, a)| a.status == ApprovalStatus::Pending)
            .map(|(i, _)| i)
            .collect();
        if let Some(sel) = self.approval_list_state.selected() {
            if let Some(&real_idx) = pending_indices.get(sel) {
                if approve {
                    self.approvals[real_idx].status = ApprovalStatus::Approved;
                    self.status_msg = "Request approved".into();
                } else {
                    self.approvals[real_idx].status = ApprovalStatus::Rejected;
                    self.status_msg = "Request rejected".into();
                }
                // Advance selection
                let remaining = self.approvals.iter().filter(|a| a.status == ApprovalStatus::Pending).count();
                if remaining == 0 {
                    self.approval_list_state.select(None);
                } else {
                    self.approval_list_state.select(Some(sel.min(remaining - 1)));
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

pub fn run_tui() -> Result<(), Box<dyn std::error::Error>> {
    enable_raw_mode()?;
    io::stdout().execute(EnterAlternateScreen)?;

    let backend = CrosstermBackend::new(io::stdout());
    let mut terminal = Terminal::new(backend)?;

    let mut app = App::new();
    let result = run_event_loop(&mut terminal, &mut app);

    disable_raw_mode()?;
    io::stdout().execute(LeaveAlternateScreen)?;

    result
}

fn run_event_loop(
    terminal: &mut Terminal<CrosstermBackend<io::Stdout>>,
    app: &mut App,
) -> Result<(), Box<dyn std::error::Error>> {
    loop {
        terminal.draw(|f| draw(f, app))?;

        if let Event::Key(key) = event::read()? {
            if key.kind != KeyEventKind::Press {
                continue;
            }

            match app.screen {
                Screen::Dashboard => match key.code {
                    KeyCode::Char('q') => return Ok(()),
                    KeyCode::Tab => {
                        let next = (app.tab.index() + 1) % Tab::ALL.len();
                        app.tab = Tab::ALL[next];
                        // Reset sub-list selection on tab switch
                        match app.tab {
                            Tab::Policies => {
                                let len = app.policies_for_selected_agent().len();
                                app.policy_list_state.select(if len > 0 { Some(0) } else { None });
                            }
                            Tab::Approvals => {
                                let pending = app.approvals.iter().filter(|a| a.status == ApprovalStatus::Pending).count();
                                app.approval_list_state.select(if pending > 0 { Some(0) } else { None });
                            }
                            _ => {}
                        }
                    }
                    KeyCode::BackTab => {
                        let prev = if app.tab.index() == 0 { Tab::ALL.len() - 1 } else { app.tab.index() - 1 };
                        app.tab = Tab::ALL[prev];
                    }
                    KeyCode::Down | KeyCode::Char('j') => app.next_in_list(),
                    KeyCode::Up | KeyCode::Char('k') => app.prev_in_list(),
                    KeyCode::Char('a') => app.begin_add(),
                    KeyCode::Char('d') => app.delete_selected(),
                    KeyCode::Char('e') => app.begin_edit_policy(),
                    KeyCode::Enter => {
                        if app.tab == Tab::Approvals {
                            app.handle_approval_action(true);
                        } else if app.tab == Tab::Policies {
                            app.begin_edit_policy();
                        }
                    }
                    KeyCode::Char('r') => {
                        if app.tab == Tab::Approvals {
                            app.handle_approval_action(false);
                        }
                    }
                    _ => {}
                },
                Screen::AddAgent => match key.code {
                    KeyCode::Esc => {
                        app.screen = Screen::Dashboard;
                    }
                    KeyCode::Enter => {
                        let name = app.new_agent_name.trim().to_string();
                        if !name.is_empty() {
                            let agent = Agent {
                                id: Uuid::new_v4(),
                                label: name.clone(),
                                active: true,
                            };
                            app.agents.push(agent);
                            app.agent_list_state.select(Some(app.agents.len() - 1));
                            app.status_msg = format!("Added agent '{name}'");
                        }
                        app.screen = Screen::Dashboard;
                    }
                    KeyCode::Backspace => { app.new_agent_name.pop(); }
                    KeyCode::Char(c) => { app.new_agent_name.push(c); }
                    _ => {}
                },
                Screen::EditPolicy => match key.code {
                    KeyCode::Esc => {
                        app.screen = Screen::Dashboard;
                    }
                    KeyCode::Tab | KeyCode::Down => {
                        let next = (app.edit_policy_field.index() + 1) % PolicyField::ALL.len();
                        app.edit_policy_field = PolicyField::ALL[next];
                    }
                    KeyCode::BackTab | KeyCode::Up => {
                        let cur = app.edit_policy_field.index();
                        let prev = if cur == 0 { PolicyField::ALL.len() - 1 } else { cur - 1 };
                        app.edit_policy_field = PolicyField::ALL[prev];
                    }
                    KeyCode::Left => {
                        if app.edit_policy_field == PolicyField::Asset {
                            if app.edit_policy.asset_index == 0 {
                                app.edit_policy.asset_index = ASSET_OPTIONS.len() - 1;
                            } else {
                                app.edit_policy.asset_index -= 1;
                            }
                        }
                    }
                    KeyCode::Right => {
                        if app.edit_policy_field == PolicyField::Asset {
                            app.edit_policy.asset_index = (app.edit_policy.asset_index + 1) % ASSET_OPTIONS.len();
                        }
                    }
                    KeyCode::Enter => {
                        app.save_policy();
                    }
                    KeyCode::Backspace => {
                        let field = get_draft_field_mut(&mut app.edit_policy, app.edit_policy_field);
                        if let Some(f) = field {
                            f.pop();
                        }
                    }
                    KeyCode::Char(c) => {
                        // Only allow digits, dot, and minus for numeric fields
                        if app.edit_policy_field != PolicyField::Asset {
                            if c.is_ascii_digit() || c == '.' || c == '-' {
                                if let Some(f) = get_draft_field_mut(&mut app.edit_policy, app.edit_policy_field) {
                                    f.push(c);
                                }
                            }
                        }
                    }
                    _ => {}
                },
            }
        }
    }
}

fn get_draft_field_mut(draft: &mut PolicyDraft, field: PolicyField) -> Option<&mut String> {
    match field {
        PolicyField::Asset => None,
        PolicyField::PerTx => Some(&mut draft.per_tx),
        PolicyField::Daily => Some(&mut draft.daily),
        PolicyField::Weekly => Some(&mut draft.weekly),
        PolicyField::ManualMin => Some(&mut draft.manual_min),
        PolicyField::ManualMax => Some(&mut draft.manual_max),
    }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

fn draw(f: &mut Frame, app: &mut App) {
    let outer = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(3), // header
            Constraint::Length(3), // tabs
            Constraint::Min(10),  // body
            Constraint::Length(1), // status bar
        ])
        .split(f.area());

    draw_header(f, app, outer[0]);
    draw_tabs(f, app, outer[1]);

    match app.tab {
        Tab::Agents => draw_agents(f, app, outer[2]),
        Tab::Policies => draw_policies(f, app, outer[2]),
        Tab::Approvals => draw_approvals(f, app, outer[2]),
    }

    draw_status(f, app, outer[3]);

    // Overlay dialogs
    match app.screen {
        Screen::AddAgent => draw_add_agent_dialog(f, app),
        Screen::EditPolicy => draw_policy_editor(f, app),
        Screen::Dashboard => {}
    }
}

fn draw_header(f: &mut Frame, app: &App, area: Rect) {
    let text = format!(
        " AgentPay Solana Admin  |  Wallet: {}  |  Agents: {}  |  Pending: {}",
        app.wallet_address,
        app.agents.len(),
        app.approvals.iter().filter(|a| a.status == ApprovalStatus::Pending).count(),
    );
    let block = Paragraph::new(text)
        .style(Style::default().fg(Color::White).bg(Color::DarkGray))
        .block(Block::default().borders(Borders::BOTTOM).border_style(Style::default().fg(Color::Cyan)));
    f.render_widget(block, area);
}

fn draw_tabs(f: &mut Frame, app: &App, area: Rect) {
    let titles: Vec<&str> = Tab::ALL.iter().map(|t| t.title()).collect();
    let tabs = Tabs::new(titles)
        .select(app.tab.index())
        .highlight_style(Style::default().fg(Color::Yellow).add_modifier(Modifier::BOLD))
        .block(Block::default().borders(Borders::BOTTOM).border_style(Style::default().fg(Color::DarkGray)));
    f.render_widget(tabs, area);
}

fn draw_agents(f: &mut Frame, app: &mut App, area: Rect) {
    let chunks = Layout::default()
        .direction(Direction::Horizontal)
        .constraints([Constraint::Percentage(40), Constraint::Percentage(60)])
        .split(area);

    // Agent list
    let items: Vec<ListItem> = app.agents.iter().map(|a| {
        let status = if a.active { "active" } else { "inactive" };
        ListItem::new(format!(" {} [{}]", a.label, status))
    }).collect();

    let list = List::new(items)
        .block(Block::default().title(" Agents (a=add, d=del) ").borders(Borders::ALL).border_style(Style::default().fg(Color::Cyan)))
        .highlight_style(Style::default().bg(Color::DarkGray).fg(Color::Yellow))
        .highlight_symbol("> ");

    f.render_stateful_widget(list, chunks[0], &mut app.agent_list_state);

    // Selected agent details
    let detail = if let Some(agent) = app.agents.get(app.agent_list_state.selected().unwrap_or(0)) {
        let policy_count = app.policies.iter().filter(|p| p.agent_id == agent.id).count();
        let lines = vec![
            Line::from(Span::styled(format!(" Label:    {}", agent.label), Style::default().fg(Color::White))),
            Line::from(Span::styled(format!(" ID:       {}", agent.id), Style::default().fg(Color::DarkGray))),
            Line::from(Span::styled(format!(" Active:   {}", agent.active), Style::default().fg(Color::White))),
            Line::from(Span::styled(format!(" Policies: {}", policy_count), Style::default().fg(Color::White))),
            Line::from(""),
            Line::from(Span::styled(" Press Tab to view policies", Style::default().fg(Color::DarkGray))),
        ];
        Paragraph::new(lines)
    } else {
        Paragraph::new(" No agent selected")
    };

    let detail_block = detail.block(
        Block::default().title(" Agent Details ").borders(Borders::ALL).border_style(Style::default().fg(Color::Cyan))
    );
    f.render_widget(detail_block, chunks[1]);
}

fn draw_policies(f: &mut Frame, app: &mut App, area: Rect) {
    let agent_label = app.selected_agent().map_or("(none)".to_string(), |a| a.label.clone());

    let agent_policies = app.policies_for_selected_agent();

    let header = Row::new(vec![
        Cell::from("Asset"),
        Cell::from("Per-Tx"),
        Cell::from("Daily"),
        Cell::from("Weekly"),
        Cell::from("Manual Approve"),
    ]).style(Style::default().fg(Color::Cyan).add_modifier(Modifier::BOLD));

    let rows: Vec<Row> = agent_policies.iter().map(|p| {
        let manual = match (p.manual_min, p.manual_max) {
            (Some(min), Some(max)) => format!("{min} - {max}"),
            _ => "-".into(),
        };
        Row::new(vec![
            Cell::from(p.asset.clone()),
            Cell::from(p.per_tx.map_or("-".into(), |v| format!("{v}"))),
            Cell::from(p.daily.map_or("-".into(), |v| format!("{v}"))),
            Cell::from(p.weekly.map_or("-".into(), |v| format!("{v}"))),
            Cell::from(manual),
        ])
    }).collect();

    let widths = [
        Constraint::Length(8),
        Constraint::Length(12),
        Constraint::Length(12),
        Constraint::Length(12),
        Constraint::Length(18),
    ];

    let table = Table::new(rows, widths)
        .header(header)
        .block(
            Block::default()
                .title(format!(" Policies for '{}' (a=add, e/Enter=edit, d=del) ", agent_label))
                .borders(Borders::ALL)
                .border_style(Style::default().fg(Color::Cyan))
        )
        .row_highlight_style(Style::default().bg(Color::DarkGray).fg(Color::Yellow))
        .highlight_symbol("> ");

    f.render_stateful_widget(table, area, &mut app.policy_list_state);
}

fn draw_approvals(f: &mut Frame, app: &mut App, area: Rect) {
    let pending: Vec<&Approval> = app.approvals.iter()
        .filter(|a| a.status == ApprovalStatus::Pending)
        .collect();

    let header = Row::new(vec![
        Cell::from("Agent"),
        Cell::from("Asset"),
        Cell::from("Amount"),
        Cell::from("Recipient"),
    ]).style(Style::default().fg(Color::Cyan).add_modifier(Modifier::BOLD));

    let rows: Vec<Row> = pending.iter().map(|a| {
        Row::new(vec![
            Cell::from(a.agent_label.clone()),
            Cell::from(a.asset.clone()),
            Cell::from(format!("{}", a.amount)),
            Cell::from(a.recipient.clone()),
        ])
    }).collect();

    let widths = [
        Constraint::Length(20),
        Constraint::Length(8),
        Constraint::Length(12),
        Constraint::Length(16),
    ];

    let table = Table::new(rows, widths)
        .header(header)
        .block(
            Block::default()
                .title(" Pending Approvals (Enter=approve, r=reject) ")
                .borders(Borders::ALL)
                .border_style(Style::default().fg(Color::Cyan))
        )
        .row_highlight_style(Style::default().bg(Color::DarkGray).fg(Color::Yellow))
        .highlight_symbol("> ");

    f.render_stateful_widget(table, area, &mut app.approval_list_state);
}

fn draw_status(f: &mut Frame, app: &App, area: Rect) {
    let status = Paragraph::new(format!(" {} | q=quit  Tab=section  arrows=nav", app.status_msg))
        .style(Style::default().fg(Color::DarkGray));
    f.render_widget(status, area);
}

// ---------------------------------------------------------------------------
// Overlay: Add agent dialog
// ---------------------------------------------------------------------------

fn centered_rect(width: u16, height: u16, area: Rect) -> Rect {
    let x = area.x + area.width.saturating_sub(width) / 2;
    let y = area.y + area.height.saturating_sub(height) / 2;
    Rect::new(x, y, width.min(area.width), height.min(area.height))
}

fn draw_add_agent_dialog(f: &mut Frame, app: &App) {
    let area = centered_rect(50, 7, f.area());
    f.render_widget(Clear, area);

    let lines = vec![
        Line::from(""),
        Line::from(Span::styled(" Agent name:", Style::default().fg(Color::Cyan))),
        Line::from(format!(" > {}_", app.new_agent_name)),
        Line::from(""),
        Line::from(Span::styled(" Enter=save  Esc=cancel", Style::default().fg(Color::DarkGray))),
    ];

    let dialog = Paragraph::new(lines)
        .block(
            Block::default()
                .title(" Add Agent ")
                .borders(Borders::ALL)
                .border_style(Style::default().fg(Color::Yellow))
        );
    f.render_widget(dialog, area);
}

// ---------------------------------------------------------------------------
// Overlay: Policy editor
// ---------------------------------------------------------------------------

fn draw_policy_editor(f: &mut Frame, app: &App) {
    let area = centered_rect(60, 15, f.area());
    f.render_widget(Clear, area);

    let title = if app.editing_policy_id.is_some() { " Edit Policy " } else { " New Policy " };

    let mut lines: Vec<Line> = vec![Line::from("")];

    for field in PolicyField::ALL {
        let selected = field == app.edit_policy_field;
        let prefix = if selected { " > " } else { "   " };
        let style = if selected {
            Style::default().fg(Color::Yellow).add_modifier(Modifier::BOLD)
        } else {
            Style::default().fg(Color::White)
        };

        let value = match field {
            PolicyField::Asset => {
                let asset = ASSET_OPTIONS[app.edit_policy.asset_index];
                if selected {
                    format!("< {} >", asset)
                } else {
                    asset.to_string()
                }
            }
            PolicyField::PerTx => display_or_empty(&app.edit_policy.per_tx, selected),
            PolicyField::Daily => display_or_empty(&app.edit_policy.daily, selected),
            PolicyField::Weekly => display_or_empty(&app.edit_policy.weekly, selected),
            PolicyField::ManualMin => display_or_empty(&app.edit_policy.manual_min, selected),
            PolicyField::ManualMax => display_or_empty(&app.edit_policy.manual_max, selected),
        };

        lines.push(Line::from(vec![
            Span::styled(prefix, style),
            Span::styled(format!("{:<20}", field.label()), style),
            Span::styled(value, style),
        ]));
    }

    lines.push(Line::from(""));
    lines.push(Line::from(Span::styled(
        "   Tab/arrows=navigate  Enter=save  Esc=cancel",
        Style::default().fg(Color::DarkGray),
    )));
    lines.push(Line::from(Span::styled(
        "   Asset: left/right to cycle  |  Fields: type digits",
        Style::default().fg(Color::DarkGray),
    )));

    let dialog = Paragraph::new(lines)
        .block(
            Block::default()
                .title(title)
                .borders(Borders::ALL)
                .border_style(Style::default().fg(Color::Yellow))
        );
    f.render_widget(dialog, area);
}

fn display_or_empty(val: &str, selected: bool) -> String {
    if val.is_empty() {
        if selected { "_".into() } else { "(not set)".into() }
    } else if selected {
        format!("{val}_")
    } else {
        val.to_string()
    }
}
