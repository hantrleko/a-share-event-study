export type ViewMode = 'research' | 'academic';
export type ThemeMode = 'light' | 'dark';
export type ColorConvention = 'ashare' | 'intl';

export type SourceKind =
  | 'demo_showcase'
  | 'ai_policy_20230713'
  | 'esg_guide_20240412'
  | 'filing_text_sample'
  | 'custom';

export type MarketMode = 'demo' | 'akshare' | 'local';
export type ModelKind = 'market' | 'market_adjusted' | 'industry' | 'ff3' | 'ff5' | 'carhart';

export interface PresetItem {
  id: SourceKind;
  title: string;
  subtitle: string;
  badge: string;
  market_mode: MarketMode;
  simulated: boolean;
  recommended_model: ModelKind;
  preview_stat?: string;
}

export interface StudyRunRequest {
  source: SourceKind;
  title?: string;
  events?: Record<string, unknown>[];
  factors?: Record<string, unknown>[] | null;
  market_mode: MarketMode;
  model: ModelKind;
  benchmark: string;
  adjust: string;
  estimation_window: [number, number];
  path_window: [number, number];
  regression_window: [number, number];
  event_windows: [number, number][];
  anticipation_window: [number, number] | null;
  run_placebo: boolean;
  placebo_draws: number;
  winsorize: number;
  market_lags: number;
  drop_event_day_limit: boolean;
  include_peer_count: boolean;
  two_way_cluster: boolean;
  industries?: string[] | null;
  event_types?: string[] | null;
  covariates?: string[] | null;
  seed?: number;
}

export interface PathPoint {
  rel_day: number;
  mean_car: number | null;
  se?: number | null;
  ci_low: number | null;
  ci_high: number | null;
  n?: number;
}

export interface GroupBarItem {
  name: string;
  n: number;
  mean_car: number | null;
  se: number | null;
  ci_low: number | null;
  ci_high: number | null;
  stars: string;
  win_rate_pct: number | null;
}

export interface DailyArPoint {
  rel_day: number;
  ar: number;
  car: number;
}

export interface EventRecord {
  event_id: string;
  code: string;
  firm_name: string;
  event_date: string;
  event_date_aligned: string;
  industry: string;
  event_type: string;
  event_type_label: string;
  car_main: number | null;
  bhar_main: number | null;
  cars_by_window: Record<string, number | null>;
  alpha: number | null;
  beta: number | null;
  n_est: number | null;
  limit_hit: boolean;
  limit_hit_days: number;
  after_close: boolean;
  rolled_forward: boolean;
  suspended: boolean;
  covariates: Record<string, unknown>;
  daily_ar: DailyArPoint[];
}

export interface WindowTestRow {
  window: string;
  t1: number;
  t2: number;
  is_anticipation: boolean;
  n: number;
  mean_car_pp: number | null;
  median_car_pp: number | null;
  mean_bhar_pp: number | null;
  preferred: string;
  preferred_label: string;
  stars: string;
  t_preferred: number | null;
  p_preferred: number | null;
  p_bh: number | null;
  t_cs: number | null;
  p_cs: number | null;
  t_bmp: number | null;
  p_bmp: number | null;
  t_kp: number | null;
  p_kp: number | null;
  t_portfolio: number | null;
  p_portfolio: number | null;
  t_corrado: number | null;
  p_corrado: number | null;
  t_corrado_kp: number | null;
  p_corrado_kp: number | null;
  t_calendar: number | null;
  p_calendar: number | null;
  t_sign: number | null;
  p_sign: number | null;
  r_bar: number | null;
  modal_share: number | null;
}

export interface RegressionModel {
  title: string;
  n: number | null;
  g: number | null;
  r2: number | null;
  r2_within: number | null;
  fe_industry: boolean;
  fe_year: boolean;
  two_way: boolean;
  cluster: string;
  engine: string;
  entries: Record<
    string,
    {
      b: number | null;
      se: number | null;
      p: number | null;
      stars: string;
      wild_p: number | null;
    }
  >;
}

export interface PlaceboPack {
  mode: string;
  label: string;
  draws: number;
  actual_pp: number;
  null_mean_pp: number | null;
  p05_pp: number | null;
  p95_pp: number | null;
  percentile: number | null;
  p_value: number | null;
  sentence: string;
  density: { x: number; y: number }[];
  histogram: { x0: number; x1: number; mid: number; density: number }[];
}

export interface TheoryLens {
  key: string;
  name_zh: string;
  name_en: string;
  chain_zh: string;
  benchmark_zh: string;
  predictions_zh: string[];
  reject_zh: string[];
  boundary_zh: string;
}

export interface RedTeamCheck {
  severity: 'info' | 'warn' | 'pass';
  title: string;
  detail: string;
  response_tip: string;
}

export interface RunPayload {
  meta: {
    slug: string;
    title: string;
    source: string;
    app_version: string;
    created_at: string;
    simulated: boolean;
    mode: string;
    model: ModelKind;
    model_label_zh: string;
    benchmark: string;
    adjust: string;
    estimation_window: [number, number];
    path_window: [number, number];
    regression_window: [number, number];
    regression_window_label: string;
    event_windows: [number, number][];
    anticipation_window: [number, number] | null;
    winsorize: number;
    market_lags: number;
    drop_event_day_limit: boolean;
    include_peer_count: boolean;
    two_way_cluster: boolean;
    r_bar: number;
    modal_share: number;
    preferred_test: string;
    preferred_label_zh: string;
    preferred_label_en: string;
    preferred_reason_zh: string;
    preferred_reason_en: string;
  };
  kpis: {
    n_events: number;
    n_firms: number;
    dropped_count: number;
    mean_car_pp: number | null;
    median_car_pp: number | null;
    win_rate_pct: number | null;
    preferred_test: string;
    preferred_t: number | null;
    preferred_p: number | null;
    stars: string;
    mean_bhar_pp: number | null;
    placebo_p_min: number | null;
  };
  insights: {
    executive_summary_zh: string[];
    red_team_checks: RedTeamCheck[];
  };
  path: PathPoint[];
  grouped_paths: {
    industry: Record<string, PathPoint[]>;
    event_type: Record<string, PathPoint[]>;
  };
  group_bars: {
    industry: GroupBarItem[];
    event_type: GroupBarItem[];
  };
  event_panel: EventRecord[];
  window_tests: WindowTestRow[];
  regressions: {
    terms: string[];
    term_labels: Record<string, string>;
    models: RegressionModel[];
    vif: Record<string, unknown>[];
    dictionary: Record<string, unknown>[];
    notes: string;
  };
  placebos: Record<string, PlaceboPack>;
  theory: {
    lenses: TheoryLens[];
    markdown: string;
  };
  audit: {
    dropped_events: Record<string, unknown>[];
    attrition: Record<string, unknown>[];
    sample_log: string;
    manifest: Record<string, unknown>;
  };
  methods: {
    zh: string;
    en: string;
  };
  latex_tables: Record<string, string>;
}

export interface RobustnessSpec {
  id: string;
  label: string;
  model: string;
  model_label: string;
  estimation: string;
  winsor: number;
  lags: number;
  n: number;
  mean_car_pp: number | null;
  ci_low: number | null;
  ci_high: number | null;
  preferred: string;
  t_preferred: number | null;
  p_preferred: number | null;
  stars: string;
}

export interface RobustnessPayload {
  specs: RobustnessSpec[];
  model_paths: {
    model: string;
    label: string;
    points: { rel_day: number; mean_car: number }[];
  }[];
  simulated: boolean;
}

export interface AuditResponse {
  total: number;
  errors: number;
  warnings: number;
  notes: number;
  can_run: boolean;
  issues: { row: number; code: string; level: string; message: string }[];
  summary: string;
}

export interface RecentReportItem {
  slug: string;
  title: string;
  source: string;
  created_at: string;
  n_events: number | null;
  mean_car_pp: number | null;
  stars: string;
  model: string;
  simulated: boolean;
}

export interface FactorUploadResponse {
  filename: string;
  rows: number;
  start: string;
  end: string;
  columns: string[];
  supported_models: ModelKind[];
  factors: Record<string, unknown>[];
}
