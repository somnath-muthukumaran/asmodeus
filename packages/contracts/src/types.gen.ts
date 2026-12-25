// Generated from openapi.yaml. Do not edit.

export interface paths {
  "/health": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["getHealth"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/events": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["listEvents"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/live": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** @description WebSocket. Each message is an Event. */
    get: operations["watchEvents"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/ideas": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["listIdeas"];
    put?: never;
    post: operations["createIdea"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/ideas/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get: operations["getIdea"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["changeIdea"];
    trace?: never;
  };
  "/ideas/{id}/state": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["changeIdeaState"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["listTickets"];
    put?: never;
    post: operations["createTicket"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get: operations["getTicket"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["changeTicket"];
    trace?: never;
  };
  "/tickets/{id}/state": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["changeTicketState"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/releases": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["listReleases"];
    put?: never;
    post: operations["createRelease"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/releases/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get: operations["getRelease"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["changeRelease"];
    trace?: never;
  };
  "/releases/{id}/state": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["changeReleaseState"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tasks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["listTasks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tasks/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get: operations["getTask"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["changeTask"];
    trace?: never;
  };
  "/tasks/{id}/state": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["changeTaskState"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export type webhooks = Record<string, never>;
export interface components {
  schemas: {
    /**
     * @description IDEA is reserved, so that ticket and idea numbers never match
     * @example PAY
     */
    AppKey: string;
    /** @example IDEA-7 */
    IdeaNumber: string;
    /** @example PAY-131 */
    TicketNumber: string;
    /** @example PAY-R4 */
    ReleaseNumber: string;
    /** @example PAY-131-BE.T3 */
    TaskNumber: string;
    /** @example AC3 */
    CheckNumber: string;
    /** @enum {string} */
    IdeaState:
      | "draft"
      | "new"
      | "discovery"
      | "requirements"
      | "screen_map"
      | "screens"
      | "split"
      | "in_build"
      | "done"
      | "declined"
      | "cancelled"
      | "archived";
    /** @enum {string} */
    RequirementsState: "writing" | "in_review" | "signed";
    /** @enum {string} */
    ScreenState:
      | "no_file"
      | "drawing"
      | "in_review"
      | "changes_asked"
      | "signed";
    /** @enum {string} */
    TicketState:
      | "waiting_for_screens"
      | "ready_for_plan"
      | "dev_plan"
      | "in_dev"
      | "in_review"
      | "in_test"
      | "ready_to_release"
      | "released"
      | "cancelled";
    /** @enum {string} */
    TaskState:
      | "not_started"
      | "working"
      | "stuck"
      | "waiting"
      | "done"
      | "stopped";
    /** @enum {string} */
    RunState:
      | "waiting_to_start"
      | "working"
      | "stuck"
      | "waiting"
      | "paused"
      | "interrupted"
      | "stopped"
      | "with_person"
      | "finished";
    /** @enum {string} */
    CheckState:
      | "not_written"
      | "written"
      | "failing"
      | "passed"
      | "passed_by_hand";
    /** @enum {string} */
    ReleaseState:
      | "planned"
      | "merging"
      | "ready_to_release"
      | "released"
      | "cancelled";
    /** @enum {string} */
    DecisionState:
      | "waiting"
      | "signed_by_one"
      | "done"
      | "sent_back"
      | "taken_back";
    /** @enum {string} */
    PageState:
      | "draft"
      | "in_review"
      | "current"
      | "out_of_date"
      | "imported"
      | "fixed"
      | "replaced"
      | "archived";
    /** @enum {string} */
    SkillState:
      | "draft"
      | "waiting_second_person"
      | "sent_back"
      | "in_use"
      | "off";
    /** @enum {string} */
    AgentState: "draft" | "in_use" | "routing_off";
    /** @enum {string} */
    StateObject:
      | "idea"
      | "requirements"
      | "screen"
      | "ticket"
      | "task"
      | "run"
      | "check"
      | "release"
      | "decision"
      | "page"
      | "skill"
      | "agent";
    /** @enum {string} */
    Role:
      | "owner"
      | "admin"
      | "lead"
      | "product"
      | "design"
      | "developer"
      | "qa";
    /** @enum {string} */
    Level: "off" | "view" | "edit" | "on";
    /** @enum {string} */
    Feature:
      | "ideas"
      | "early"
      | "start"
      | "tickets"
      | "cancel"
      | "releases"
      | "knowledge"
      | "designs"
      | "running"
      | "pause"
      | "code"
      | "models"
      | "skills"
      | "instr"
      | "tools"
      | "costs"
      | "settings"
      | "people"
      | "apps";
    /** @enum {string} */
    DecisionKind:
      | "prd"
      | "map"
      | "screens"
      | "split"
      | "plan"
      | "review"
      | "test"
      | "merge"
      | "release"
      | "budget"
      | "access"
      | "conflict"
      | "stale"
      | "questions"
      | "idea"
      | "bug"
      | "app"
      | "page"
      | "file";
    /** @enum {string} */
    Part: "backend" | "frontend" | "testing";
    /** @enum {string} */
    TicketKind: "feature" | "bug" | "small_change";
    /** @enum {string} */
    Horizon: "now" | "next" | "later";
    /** @enum {string} */
    Effort: "low" | "medium" | "high";
    /** @enum {string} */
    FlagKind: "paused" | "late" | "stuck" | "out_of_date";
    Flag: {
      kind: components["schemas"]["FlagKind"];
      reason: string;
      /** @description The person or decision that clears the flag */
      clearedBy: {
        personId?: string;
        decisionId?: string;
      };
    };
    Signature: {
      personId: string;
      role: components["schemas"]["Role"];
      standingInFor?: string;
      /** Format: date-time */
      at: string;
      note?: string;
    };
    Stored: {
      id: string;
      /** @description Goes up by one with each save. Not the version people see */
      revision: number;
      /** Format: date-time */
      createdAt: string;
      /** Format: date-time */
      updatedAt: string;
    };
    Organisation: components["schemas"]["Stored"] & {
      name: string;
      shortName: string;
      ownerIds: string[];
      timeZone: string;
      /** @description The working week */
      week: string;
      currency: string;
      /** @enum {string} */
      storage: "local" | "team_server";
      /** @description How long run logs are kept */
      logTime: string;
      /** @description Where documents are kept */
      docsPlace: string;
    };
    Person: components["schemas"]["Stored"] & {
      name: string;
      email: string;
      role: components["schemas"]["Role"];
      /** @enum {string} */
      status: "active" | "invited" | "deactivated";
      appIds: string[];
      /** @example 2026-03-09 */
      standInUntil?: string;
      /** @description Personal settings */
      settings?: {
        [key: string]: unknown;
      };
    };
    App: components["schemas"]["Stored"] & {
      name: string;
      key: components["schemas"]["AppKey"];
      codePlace?: string;
      /** @description Key of the strategy */
      strategy: string;
      peopleIds: string[];
      archived: boolean;
      /** @description Decision rules that differ for this app */
      decisionRules?: {
        [key: string]: unknown;
      };
      /** @description Limits of this app */
      limits?: {
        [key: string]: unknown;
      };
      /** @description Tool rules of this app */
      toolRules?: {
        [key: string]: unknown;
      };
    };
    Chat: components["schemas"]["Stored"] & {
      personId: string;
      appId?: string;
      title: string;
      private: boolean;
    };
    Message: components["schemas"]["Stored"] & {
      chatId: string;
      /** @description Left out when an agent wrote the message */
      personId?: string;
      text: string;
    };
    Idea: components["schemas"]["Stored"] & {
      number: components["schemas"]["IdeaNumber"];
      appId: string;
      ownerId: string;
      title: string;
      problem?: string;
      /** @description Who it is for */
      whoFor?: string;
      horizon?: components["schemas"]["Horizon"];
      goal?: string;
      /** @description People who want this too */
      wantedByIds: string[];
      /**
       * Format: double
       * @description Left out for people who may not see costs
       */
      cost?: number;
      state: components["schemas"]["IdeaState"];
      flags: components["schemas"]["Flag"][];
    };
    Requirements: components["schemas"]["Stored"] & {
      ideaId: string;
      version: number;
      state: components["schemas"]["RequirementsState"];
      sections: {
        [key: string]: unknown;
      }[];
      signOffPoints: {
        text: string;
        signature?: components["schemas"]["Signature"];
      }[];
      comments: {
        [key: string]: unknown;
      }[];
      suggestions: {
        [key: string]: unknown;
      }[];
    };
    Screen: components["schemas"]["Stored"] & {
      ideaId?: string;
      ticketId?: string;
      flow: string;
      name: string;
      version: number;
      state: components["schemas"]["ScreenState"];
      /** @description One file for each state of the screen */
      files: {
        main?: string;
        empty?: string;
        loading?: string;
        error?: string;
      };
      signature?: components["schemas"]["Signature"];
      comments: {
        [key: string]: unknown;
      }[];
    };
    Ticket: components["schemas"]["Stored"] & {
      number: components["schemas"]["TicketNumber"];
      appId: string;
      ideaId?: string;
      releaseId?: string;
      ownerId: string;
      title: string;
      kind: components["schemas"]["TicketKind"];
      state: components["schemas"]["TicketState"];
      parts: components["schemas"]["Part"][];
      /**
       * Format: double
       * @description Left out for people who may not see costs
       */
      limit?: number;
      /**
       * Format: double
       * @description Left out for people who may not see costs
       */
      spend?: number;
      links: string[];
      flags: components["schemas"]["Flag"][];
    };
    Task: components["schemas"]["Stored"] & {
      number: components["schemas"]["TaskNumber"];
      ticketId: string;
      part: components["schemas"]["Part"];
      /** @description Files the task may change */
      files: string[];
      dependsOnIds: string[];
      agreements: {
        [key: string]: unknown;
      }[];
      state: components["schemas"]["TaskState"];
      flags: components["schemas"]["Flag"][];
    };
    Run: components["schemas"]["Stored"] & {
      /** @description Left out when the agent works on an idea */
      taskId?: string;
      agentId: string;
      /** @description Key of the sub-agent */
      subAgent?: string;
      personId: string;
      computer: string;
      provider: string;
      model: string;
      effort: components["schemas"]["Effort"];
      state: components["schemas"]["RunState"];
      checkpoints: {
        [key: string]: unknown;
      }[];
      /**
       * Format: double
       * @description Left out for people who may not see costs
       */
      cost?: number;
      /** @description Strategy, instructions and skills the run started with */
      setup: {
        [key: string]: unknown;
      };
    };
    Check: components["schemas"]["Stored"] & {
      number: components["schemas"]["CheckNumber"];
      ticketId: string;
      text: string;
      /** @description Where in the requirements it comes from */
      source?: string;
      test?: string;
      evidence?: string;
      codeVersion?: string;
      state: components["schemas"]["CheckState"];
    };
    Release: components["schemas"]["Stored"] & {
      number: components["schemas"]["ReleaseNumber"];
      appId: string;
      name: string;
      /** @example 2026-03-09 */
      date?: string;
      ownerId: string;
      /** @description In merge order */
      ticketIds: string[];
      state: components["schemas"]["ReleaseState"];
      note?: string;
      flags: components["schemas"]["Flag"][];
    };
    Decision: components["schemas"]["Stored"] & {
      kind: components["schemas"]["DecisionKind"];
      appId?: string;
      itemKind: components["schemas"]["ObjectKind"];
      itemId: string;
      question: string;
      reason: string;
      facts: string[];
      notReadyBecause?: string;
      mayDecide: components["schemas"]["Role"][];
      signatures: components["schemas"]["Signature"][];
      answer?: string;
      /** @description What happens after a yes */
      afterYes: string;
      /** @description What happens after a no */
      afterNo: string;
      state: components["schemas"]["DecisionState"];
    };
    Page: components["schemas"]["Stored"] & {
      folder: string;
      title: string;
      sections: {
        [key: string]: unknown;
      }[];
      ownerId: string;
      version: number;
      state: components["schemas"]["PageState"];
      /** @example 2026-03-09 */
      reviewDate?: string;
      /** @description Agents that used the page */
      usedByAgentIds: string[];
      flags: components["schemas"]["Flag"][];
    };
    Skill: components["schemas"]["Stored"] & {
      name: string;
      source: string;
      text: string;
      tests: {
        [key: string]: unknown;
      }[];
      versions: {
        [key: string]: unknown;
      }[];
      agentIds: string[];
      state: components["schemas"]["SkillState"];
    };
    Agent: components["schemas"]["Stored"] & {
      key: string;
      name: string;
      group: string;
      /** @description Model, fallback, effort and tools */
      setup: {
        [key: string]: unknown;
      };
      instructions: string;
      subAgents: {
        [key: string]: unknown;
      }[];
      versions: {
        [key: string]: unknown;
      }[];
      state: components["schemas"]["AgentState"];
    };
    ActivityEntry: components["schemas"]["Stored"] & {
      personId: string;
      action: string;
      itemKind: components["schemas"]["ObjectKind"];
      itemId: string;
      before?: string;
      after?: string;
      note?: string;
      /** Format: date-time */
      time: string;
      standingInForId?: string;
    };
    CostLine: components["schemas"]["Stored"] & {
      runId: string;
      provider: string;
      model: string;
      /** Format: int64 */
      tokens: number;
      /**
       * Format: double
       * @description Left out for people who may not see costs
       */
      usd?: number;
      /** @description Whether the cost is known */
      known: boolean;
      appId: string;
      ticketId?: string;
      personId: string;
      /** Format: date-time */
      time: string;
    };
    StateChange: {
      /** @description The new state */
      to: string;
      revision: number;
      note?: string;
    };
    IdeaNew: {
      appId: string;
      title: string;
      problem?: string;
      whoFor?: string;
      horizon?: components["schemas"]["Horizon"];
      goal?: string;
    };
    TicketNew: {
      appId: string;
      ideaId?: string;
      title: string;
      kind: components["schemas"]["TicketKind"];
    };
    ReleaseNew: {
      appId: string;
      name: string;
      /** @example 2026-03-09 */
      date?: string;
    };
    IdeaChange: {
      revision: number;
      ownerId?: string;
      title?: string;
      problem?: string;
      whoFor?: string;
      horizon?: components["schemas"]["Horizon"];
      goal?: string;
    };
    TicketChange: {
      revision: number;
      ownerId?: string;
      /** @description An empty text takes the ticket out of its release */
      releaseId?: string;
      title?: string;
      kind?: components["schemas"]["TicketKind"];
    };
    ReleaseChange: {
      revision: number;
      ownerId?: string;
      name?: string;
      /** @example 2026-03-09 */
      date?: string;
      note?: string;
      ticketIds?: string[];
    };
    TaskChange: {
      revision: number;
      files?: string[];
      dependsOnIds?: string[];
    };
    /** @enum {string} */
    ObjectKind:
      | "organisation"
      | "person"
      | "app"
      | "chat"
      | "message"
      | "idea"
      | "requirements"
      | "screen"
      | "ticket"
      | "task"
      | "run"
      | "check"
      | "release"
      | "decision"
      | "page"
      | "skill"
      | "agent"
      | "activity_entry"
      | "cost_line";
    Event: {
      /** Format: int64 */
      number: number;
      /** Format: date-time */
      at: string;
      /** @enum {string} */
      change: "created" | "saved" | "state_changed" | "removed";
      object: components["schemas"]["ObjectKind"];
      id: string;
      revision: number;
      personId?: string;
    };
    EventList: {
      events: components["schemas"]["Event"][];
      /** Format: int64 */
      latest: number;
    };
    /** @enum {string} */
    ErrorCode:
      | "not_signed_in"
      | "not_allowed"
      | "not_found"
      | "invalid"
      | "wrong_step"
      | "conflict"
      | "internal";
    Error: {
      code: components["schemas"]["ErrorCode"];
      message: string;
    };
    Conflict: {
      code: components["schemas"]["ErrorCode"];
      message: string;
      /** @description What was sent */
      sent: {
        [key: string]: unknown;
      };
      /** @description What is saved now */
      saved: {
        [key: string]: unknown;
      };
    };
    Health: {
      /** @enum {string} */
      status: "ok";
    };
    GrantLevels: {
      admin: components["schemas"]["Level"];
      lead: components["schemas"]["Level"];
      product: components["schemas"]["Level"];
      design: components["schemas"]["Level"];
      developer: components["schemas"]["Level"];
      qa: components["schemas"]["Level"];
    };
    AccessFeature: {
      key: components["schemas"]["Feature"];
      name: string;
      group: string;
      levels: components["schemas"]["Level"][];
      editMeans?: string;
      needs?: components["schemas"]["Feature"];
      default: components["schemas"]["GrantLevels"];
    };
    AccessDefaults: {
      roles: components["schemas"]["Role"][];
      features: components["schemas"]["AccessFeature"][];
    };
    /** @enum {string} */
    StrategyStageKey:
      | "discovery"
      | "prd"
      | "ux"
      | "slicing"
      | "plan"
      | "build"
      | "review"
      | "testing"
      | "release";
    /** @enum {string} */
    DecisionRule: "one is enough" | "each role signs";
    DecisionDefault: {
      key: components["schemas"]["DecisionKind"];
      name: string;
      roles: components["schemas"]["Role"][];
      rule: components["schemas"]["DecisionRule"];
      about: string;
      strategyStage?: components["schemas"]["StrategyStageKey"];
    };
    DecisionDefaults: {
      decisions: components["schemas"]["DecisionDefault"][];
    };
    /** @enum {string} */
    StageDepth: "full" | "light" | "off";
    /** @enum {string} */
    DecidedBy: "person" | "risky" | "agent" | "none";
    StrategyStages: {
      discovery: components["schemas"]["StageDepth"];
      prd: components["schemas"]["StageDepth"];
      ux: components["schemas"]["StageDepth"];
      slicing: components["schemas"]["StageDepth"];
      plan: components["schemas"]["StageDepth"];
      build: components["schemas"]["StageDepth"];
      release: components["schemas"]["StageDepth"];
    };
    StrategyDecidedBy: {
      discovery?: components["schemas"]["DecidedBy"];
      prd?: components["schemas"]["DecidedBy"];
      ux?: components["schemas"]["DecidedBy"];
      slicing?: components["schemas"]["DecidedBy"];
      plan?: components["schemas"]["DecidedBy"];
      build?: components["schemas"]["DecidedBy"];
      review?: components["schemas"]["DecidedBy"];
      testing?: components["schemas"]["DecidedBy"];
      release?: components["schemas"]["DecidedBy"];
    };
    StrategyStage: {
      key: components["schemas"]["StrategyStageKey"];
      name: string;
      agents: string[];
      lightMeans: string;
    };
    Strategy: {
      name: string;
      custom: boolean;
      for: string;
      about: string;
      stages: components["schemas"]["StrategyStages"];
      decidedBy: components["schemas"]["StrategyDecidedBy"];
      agentsOff: string[];
      /** @enum {string} */
      review: "full" | "one" | "self" | "none";
      /** @enum {string} */
      testing: "all" | "critical" | "smoke" | "none";
      /** @enum {string} */
      lands: "main" | "proto" | "throw";
      /** @enum {string} */
      models: "quality" | "balanced" | "cost";
      /** Format: double */
      ticketBudgetUSD: number;
      tasksAtOnce: number;
    };
    StrategyDefaults: {
      stages: components["schemas"]["StrategyStage"][];
      decidedByValues: {
        person: string;
        risky: string;
        agent: string;
        none: string;
      };
      strategies: {
        [key: string]: components["schemas"]["Strategy"];
      };
    };
    AgentModel: {
      provider: string;
      model: string;
    };
    AgentGroup: {
      key: string;
      name: string;
    };
    SubAgentDefault: {
      key: string;
      name: string;
      does: string;
      /** @description Empty means the model of the lead */
      model: string | null;
    };
    AgentDefault: {
      key: string;
      name: string;
      group: string;
      does: string;
      model: string;
      fallback: string;
      effort: components["schemas"]["Effort"];
      skills: string[];
      subAgents: components["schemas"]["SubAgentDefault"][];
    };
    SkillDefault: {
      key: string;
      name: string;
      about: string;
      /** @enum {string} */
      source: "Organisation" | "Project repo";
      alwaysFor: string[];
    };
    ToolDefault: {
      name: string;
      /** @enum {string} */
      kind: "CLI" | "MCP";
      about: string;
      everyAgent: boolean;
      agents: string[];
      /** @enum {string} */
      default: "always on" | "on";
    };
    /** @enum {string} */
    PermissionKey: "read" | "write" | "run" | "net" | "secrets";
    Permission: {
      key: components["schemas"]["PermissionKey"];
      name: string;
      about: string;
    };
    /** @enum {string} */
    PermissionAnswer: "allow" | "ask" | "never";
    AgentPermissions: {
      read?: components["schemas"]["PermissionAnswer"];
      write?: components["schemas"]["PermissionAnswer"];
      run?: components["schemas"]["PermissionAnswer"];
      net?: components["schemas"]["PermissionAnswer"];
      secrets?: components["schemas"]["PermissionAnswer"];
    };
    AgentDefaults: {
      models: {
        [key: string]: components["schemas"]["AgentModel"];
      };
      groups: components["schemas"]["AgentGroup"][];
      agents: components["schemas"]["AgentDefault"][];
      skills: components["schemas"]["SkillDefault"][];
      tools: components["schemas"]["ToolDefault"][];
      permissions: components["schemas"]["Permission"][];
      permissionDefaults: {
        [key: string]: components["schemas"]["AgentPermissions"];
      };
    };
    /** @enum {string} */
    InternetAccess: "none" | "registry" | "any";
    ToolDefaults: {
      alwaysOn: string[];
      internet: {
        values: {
          none: string;
          registry: string;
          any: string;
        };
        default: components["schemas"]["InternetAccess"];
      };
      protectedFiles: string[];
      commands: {
        order: string;
        run: string[];
        ask: string[];
        never: string[];
      };
    };
    /** @enum {string} */
    NotificationKey:
      | "decision"
      | "blocked"
      | "done"
      | "mention"
      | "usage"
      | "signin"
      | "weekly";
    NotificationEvent: {
      key: components["schemas"]["NotificationKey"];
      name: string;
      about: string;
      inbox: boolean;
      desktop: boolean;
      email: boolean;
    };
    NotificationDefaults: {
      events: components["schemas"]["NotificationEvent"][];
    };
  };
  responses: {
    /** @description The request is not valid */
    Invalid: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    /** @description Not signed in */
    NotSignedIn: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    /** @description Not allowed */
    NotAllowed: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    /** @description Not found */
    NotFound: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    /** @description The revision is old */
    Conflict: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Conflict"];
      };
    };
    /** @description This step is not possible */
    WrongStep: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
  };
  parameters: {
    id: string;
    /** @description Number of the last event already seen */
    after: number;
    ticketId: string;
  };
  requestBodies: never;
  headers: never;
  pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
  getHealth: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The server is running */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Health"];
        };
      };
    };
  };
  listEvents: {
    parameters: {
      query?: {
        /** @description Number of the last event already seen */
        after?: components["parameters"]["after"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Events after the given number */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EventList"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
    };
  };
  watchEvents: {
    parameters: {
      query?: {
        /** @description Number of the last event already seen */
        after?: components["parameters"]["after"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Switching to WebSocket */
      101: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
    };
  };
  listIdeas: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The ideas */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Idea"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  createIdea: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["IdeaNew"];
      };
    };
    responses: {
      /** @description The new idea */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Idea"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getIdea: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The idea */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Idea"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  changeIdea: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["IdeaChange"];
      };
    };
    responses: {
      /** @description The saved idea */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Idea"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
    };
  };
  changeIdeaState: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StateChange"];
      };
    };
    responses: {
      /** @description The saved idea */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Idea"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
      422: components["responses"]["WrongStep"];
    };
  };
  listTickets: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The tickets */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Ticket"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  createTicket: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TicketNew"];
      };
    };
    responses: {
      /** @description The new ticket */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Ticket"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getTicket: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The ticket */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Ticket"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  changeTicket: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TicketChange"];
      };
    };
    responses: {
      /** @description The saved ticket */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Ticket"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
    };
  };
  changeTicketState: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StateChange"];
      };
    };
    responses: {
      /** @description The saved ticket */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Ticket"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
      422: components["responses"]["WrongStep"];
    };
  };
  listReleases: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The releases */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Release"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  createRelease: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReleaseNew"];
      };
    };
    responses: {
      /** @description The new release */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Release"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getRelease: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The release */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Release"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  changeRelease: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReleaseChange"];
      };
    };
    responses: {
      /** @description The saved release */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Release"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
    };
  };
  changeReleaseState: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StateChange"];
      };
    };
    responses: {
      /** @description The saved release */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Release"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
      422: components["responses"]["WrongStep"];
    };
  };
  listTasks: {
    parameters: {
      query: {
        ticketId: components["parameters"]["ticketId"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The tasks */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Task"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getTask: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The task */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Task"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  changeTask: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TaskChange"];
      };
    };
    responses: {
      /** @description The saved task */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Task"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
    };
  };
  changeTaskState: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StateChange"];
      };
    };
    responses: {
      /** @description The saved task */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Task"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
      422: components["responses"]["WrongStep"];
    };
  };
}
