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
}
export type webhooks = Record<string, never>;
export interface components {
  schemas: {
    /**
     * @description IDEA is reserved, so that ticket and idea numbers never match
     * @example PAY
     */
    AppKey: string;
    /**
     * @description Counted for the whole organisation
     * @example IDEA-7
     */
    IdeaNumber: string;
    /**
     * @description Short name of a part of a ticket
     * @example BE
     */
    PartName: string;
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
    DocumentState: "writing" | "in_review" | "signed";
    /** @enum {string} */
    StageRunState:
      | "waiting"
      | "running"
      | "checking"
      | "deciding"
      | "done"
      | "skipped";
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
      | "taken_back"
      | "void";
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
    AgentState: "draft" | "in_use" | "off";
    /** @enum {string} */
    StateObject:
      | "idea"
      | "document"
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
      | "stage_run";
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
      | "what"
      | "look"
      | "plan_price"
      | "accept"
      | "release"
      | "budget"
      | "access"
      | "conflict"
      | "stale"
      | "questions"
      | "stuck"
      | "idea"
      | "bug"
      | "app"
      | "page"
      | "file";
    /** @enum {string} */
    GateKey: "what" | "look" | "plan_price" | "accept";
    /** @enum {string} */
    StageKey:
      | "discovery"
      | "prd"
      | "map"
      | "screens"
      | "slicing"
      | "plan"
      | "tests"
      | "build"
      | "review"
      | "testing"
      | "release";
    /** @enum {string} */
    ItemKind: "idea" | "ticket" | "task";
    /** @enum {string} */
    DocumentType:
      | "note"
      | "brief"
      | "requirements"
      | "screen_map"
      | "screen"
      | "split"
      | "ticket_plan"
      | "tests"
      | "handover"
      | "findings"
      | "proof";
    /** @enum {string} */
    FactTrust: "confirmed" | "sourced" | "assumed";
    /** @enum {string} */
    TriesChoice: "every" | "risky_and_last" | "risky";
    /** @enum {string} */
    TriesValue: "every" | "risky_and_last" | "risky" | "result";
    /** @enum {string} */
    ModelSize: "small" | "standard" | "strong";
    /** @enum {string} */
    AgentSize:
      | "small"
      | "standard"
      | "strong"
      | "by_ticket"
      | "one_above_writer";
    /** @enum {string} */
    AgentKey:
      | "shaper"
      | "designer"
      | "planner"
      | "builder"
      | "reviewer"
      | "tester";
    /** @enum {string} */
    RiskKind:
      | "money"
      | "sign_in"
      | "personal_data"
      | "migration"
      | "breaks_agreement";
    /** @enum {string} */
    StopReason: "by_person" | "limit_reached" | "failed";
    /** @enum {string} */
    AgreementKind: "openapi" | "proto" | "events" | "shared_table";
    /** @enum {string} */
    RunKind: "opens" | "command" | "tests_only";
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
      roles: components["schemas"]["Role"][];
      models?: components["schemas"]["ModelChoices"];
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
      /** @description The repository that holds the documents */
      docsRepositoryId?: string;
      runRecipe?: components["schemas"]["RunRecipe"];
      models?: components["schemas"]["ModelChoices"];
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
    ModelChoice: {
      provider: string;
      model: string;
    };
    ModelChoices: {
      small?: components["schemas"]["ModelChoice"];
      standard?: components["schemas"]["ModelChoice"];
      strong?: components["schemas"]["ModelChoice"];
    };
    Repository: components["schemas"]["Stored"] & {
      appId: string;
      name: string;
      /** @description Address or folder */
      place: string;
      mainBranch: string;
      languages: string[];
      commands: {
        install?: string;
        build?: string;
        test?: string;
        start?: string;
      };
      protectedFiles: string[];
      /** @description The last commit known to work */
      lastGoodCommit?: string;
    };
    Agreement: components["schemas"]["Stored"] & {
      fromRepositoryId: string;
      toRepositoryId: string;
      kind: components["schemas"]["AgreementKind"];
      file: string;
      version: number;
      tests: string[];
    };
    RunPart: {
      repositoryId: string;
      kind: components["schemas"]["RunKind"];
      install?: string;
      start?: string;
      address?: string;
      readyWhen?: string;
      tests?: string;
      /** @description Names of the settings it needs, never their values */
      settings: string[];
      database?: string;
    };
    RunRecipe: {
      /** @description In the order they start */
      parts: components["schemas"]["RunPart"][];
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
      tries?: components["schemas"]["TriesChoice"];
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
    /** @description A version of a document or a screen */
    DocumentRef: {
      /** @description Id of the document or the screen */
      documentId: string;
      version: number;
      fingerprint: string;
    };
    RepositoryCommit: {
      repositoryId: string;
      commit: string;
    };
    StageRun: components["schemas"]["Stored"] & {
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      stage: components["schemas"]["StageKey"];
      attempt: number;
      state: components["schemas"]["StageRunState"];
      strategyKey: string;
      /** @description The strategy as it was when the run started */
      strategy: components["schemas"]["Strategy"];
      reads: components["schemas"]["DocumentRef"][];
      wrote: components["schemas"]["DocumentRef"][];
      /** @description The run ended without a result that counts; a new run follows */
      sentBack: boolean;
      reason?: string;
    };
    Fact: {
      text: string;
      trust: components["schemas"]["FactTrust"];
      source?: string;
    };
    Document: components["schemas"]["Stored"] & {
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      type: components["schemas"]["DocumentType"];
      version: number;
      file: string;
      fingerprint: string;
      state: components["schemas"]["DocumentState"];
      facts: components["schemas"]["Fact"][];
      /** @description Who last changed it by hand. Left out when no person did */
      authorId?: string;
    };
    Brief: components["schemas"]["Document"] & {
      problem: string;
      /** @description Who it is for */
      whoFor: string;
      openQuestions: string[];
      signature?: components["schemas"]["Signature"];
    };
    Note: components["schemas"]["Document"] & {
      /** @description What is wrong or wanted */
      text: string;
      where: string;
      howToCheck: string;
      points: components["schemas"]["Point"][];
      /** @description Highest point number ever given */
      lastPoint: number;
    };
    Point: {
      /** @description Never changes and is never used again */
      number: number;
      text: string;
    };
    Requirements: components["schemas"]["Document"] & {
      sections: {
        [key: string]: unknown;
      }[];
      points: components["schemas"]["Point"][];
      /** @description Highest point number ever given */
      lastPoint: number;
      signature?: components["schemas"]["Signature"];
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
      /** @description Left out without a file */
      fingerprint?: string;
      /** @description Who last changed it by hand. Left out when no person did */
      authorId?: string;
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
      parts: components["schemas"]["PartName"][];
      /** @description People who changed the code by hand after taking over */
      codeAuthorIds: string[];
      covers: components["schemas"]["TicketCovers"];
      /** @description Tickets that have to be merged first */
      needsIds: string[];
      repositories: components["schemas"]["TicketRepository"][];
      size?: components["schemas"]["ModelSize"];
      /** @description Left out until the ticket is planned, like the size */
      sizeReason?: string;
      /** @description Empty means not risky */
      risks: components["schemas"]["RiskKind"][];
      /** @description Left out for people who may not see costs */
      range?: components["schemas"]["PriceRange"];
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
    TicketCovers: {
      /** @description Numbers of the points */
      points: number[];
      screenIds: string[];
    };
    TicketRepository: {
      repositoryId: string;
      branch: string;
      commit?: string;
      merged: boolean;
    };
    PriceRange: {
      /** Format: double */
      low: number;
      /** Format: double */
      high: number;
    };
    Task: components["schemas"]["Stored"] & {
      number: components["schemas"]["TaskNumber"];
      ticketId: string;
      part: components["schemas"]["PartName"];
      repositoryId: string;
      /** @description Files the task may change */
      files: string[];
      dependsOnIds: string[];
      agreementIds: string[];
      state: components["schemas"]["TaskState"];
      flags: components["schemas"]["Flag"][];
    };
    Run: components["schemas"]["Stored"] & {
      /** @description Left out when the agent works on an idea */
      taskId?: string;
      agentId: string;
      /** @description The group or the question of this copy */
      copy?: string;
      size: components["schemas"]["ModelSize"];
      /** @description Used when there is no task */
      ideaId?: string;
      stopReason?: components["schemas"]["StopReason"];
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
      /** @description One for each repository */
      commits: components["schemas"]["RepositoryCommit"][];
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
      /** @description The document versions the answer covers */
      versions: components["schemas"]["DocumentRef"][];
      /** @description The commits the answer covers */
      commits: components["schemas"]["RepositoryCommit"][];
      rule: components["schemas"]["DecisionRule"];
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
      files: string[];
      /** @description Files that may run */
      scripts: string[];
      imported?: {
        address: string;
        version: string;
        licence: string;
      };
      alwaysForStage: components["schemas"]["StageKey"][];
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
      /** @description Set for an own agent */
      copyOf?: components["schemas"]["AgentKey"];
      size: components["schemas"]["AgentSize"];
      /** @description Model, fallback, effort and tools */
      setup: {
        [key: string]: unknown;
      };
      instructions: string;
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
      | "document"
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
      | "cost_line"
      | "stage_run"
      | "repository"
      | "agreement";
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
      gate?: components["schemas"]["GateKey"];
    };
    DecisionDefaults: {
      decisions: components["schemas"]["DecisionDefault"][];
      gates: components["schemas"]["GateKey"][];
    };
    /** @enum {string} */
    StageDepth: "full" | "light" | "off";
    StrategyStages: {
      discovery: components["schemas"]["StageDepth"];
      prd: components["schemas"]["StageDepth"];
      ux: components["schemas"]["StageDepth"];
      slicing: components["schemas"]["StageDepth"];
      plan: components["schemas"]["StageDepth"];
      build: components["schemas"]["StageDepth"];
      release: components["schemas"]["StageDepth"];
    };
    StrategyStage: {
      key: components["schemas"]["StrategyStageKey"];
      name: string;
      agents: components["schemas"]["AgentKey"][];
      lightMeans?: string;
    };
    /** @enum {string} */
    Lands: "main" | "proto" | "throw";
    /** @enum {string} */
    GateMode: "person" | "auto" | "none";
    /** @enum {string} */
    DocumentReader: "always" | "when_auto" | "never";
    /** @enum {string} */
    TestScope: "all" | "critical" | "main_path" | "none";
    /** @enum {string} */
    WalkScope: "every" | "risky" | "never";
    StrategyGates: {
      what: components["schemas"]["GateMode"];
      look: components["schemas"]["GateMode"];
      plan_price: components["schemas"]["GateMode"];
    };
    ReviewerCounts: {
      normal: number;
      risky: number;
      small: number;
    };
    Strategy: {
      name: string;
      custom: boolean;
      for: string;
      about: string;
      lands: components["schemas"]["Lands"];
      /** Format: double */
      ticketBudgetUSD: number;
      /** @description One short note takes the place of the documents */
      note: boolean;
      stages: components["schemas"]["StrategyStages"];
      gates: components["schemas"]["StrategyGates"];
      tries: components["schemas"]["TriesValue"];
      documentReader: components["schemas"]["DocumentReader"];
      reviewers: components["schemas"]["ReviewerCounts"];
      tests: components["schemas"]["TestScope"];
      walk: components["schemas"]["WalkScope"];
      copiesAtOnce: number;
    };
    GateDefault: {
      key: components["schemas"]["GateKey"];
      name: string;
      after: components["schemas"]["StrategyStageKey"];
    };
    FirstQuestion: {
      question: string;
      answers: {
        answer: string;
        strategy: string;
      }[];
    };
    StrategyDefaults: {
      stages: components["schemas"]["StrategyStage"][];
      strategies: {
        [key: string]: components["schemas"]["Strategy"];
      };
      gates: components["schemas"]["GateDefault"][];
      gateValues: {
        person: string;
        auto: string;
        none: string;
      };
      firstQuestion: components["schemas"]["FirstQuestion"];
      tryValues: {
        every: string;
        risky_and_last: string;
        risky: string;
        result: string;
      };
    };
    SizeDefault: {
      key: components["schemas"]["ModelSize"];
      name: string;
      for: string;
    };
    BuiltInAgent: {
      key: string;
      name: string;
      does: string;
      size: components["schemas"]["ModelSize"];
      sizeForAnswers: components["schemas"]["ModelSize"];
    };
    /** @enum {string} */
    AgentStage:
      | "discovery"
      | "prd"
      | "ux"
      | "slicing"
      | "plan"
      | "build"
      | "review"
      | "testing"
      | "release"
      | "documents";
    AgentDefault: {
      key: components["schemas"]["AgentKey"];
      name: string;
      does: string;
      stages: components["schemas"]["AgentStage"][];
      size: components["schemas"]["AgentSize"];
      effort: components["schemas"]["Effort"];
      skills: string[];
      otherModelThanWriter?: boolean;
    };
    SkillDefault: {
      key: string;
      name: string;
      about: string;
      /** @enum {string} */
      source: "Organisation" | "Project repo";
      alwaysForStage: components["schemas"]["StageKey"][];
      /** @description Set when the skill belongs to one agent only */
      agent?: string;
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
    HelperDefault: {
      key: string;
      name: string;
      does: string;
      size: components["schemas"]["ModelSize"];
      atOnce: number;
    };
    SplitDefaults: {
      ways: ("code" | "batch" | "side_by_side" | "one")[];
      /** @enum {string} */
      default: "code" | "batch" | "side_by_side" | "one";
      batch: {
        fromFiles: number;
        pilotFiles: number;
        filesPerGroup: number;
        stopAfterSameFailure: number;
      };
      sideBySide: {
        max: number;
      };
      newContextAt: {
        tokens: number;
        smallTokens: number;
        /** Format: double */
        shareOfWindow: number;
      };
      splitTicketFromLines: number;
    };
    ProviderModel: {
      key: string;
      name: string;
      about: string;
    };
    Provider: {
      key: string;
      name: string;
      by: string;
      command: string;
      models: components["schemas"]["ProviderModel"][];
      default: string;
    };
    /** @description Key of a provider, then key of one of its models */
    ProviderAndModel: string[];
    ProviderDefaults: {
      providers: components["schemas"]["Provider"][];
      sizes: {
        default: {
          small: components["schemas"]["ProviderAndModel"];
          standard: components["schemas"]["ProviderAndModel"];
          strong: components["schemas"]["ProviderAndModel"];
        };
        fallback: string;
      };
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
      sizes: components["schemas"]["SizeDefault"][];
      builtIn: components["schemas"]["BuiltInAgent"];
      agents: components["schemas"]["AgentDefault"][];
      skills: components["schemas"]["SkillDefault"][];
      tools: components["schemas"]["ToolDefault"][];
      permissions: components["schemas"]["Permission"][];
      permissionDefaults: {
        [key: string]: components["schemas"]["AgentPermissions"];
      };
      helper: components["schemas"]["HelperDefault"];
      split: components["schemas"]["SplitDefaults"];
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
}
