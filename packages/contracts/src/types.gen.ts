// Generated from openapi.yaml. Do not edit.

export interface paths {
  "/health": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Says that the server runs */
    get: operations["getHealth"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/me": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Who asks, and what they may do
     * @description Ask again after an event about a person or the organisation. Then a change of the table works in open windows too
     */
    get: operations["getMe"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/counts": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** What waits for the person and what works for them */
    get: operations["getCounts"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/first-steps": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * What a person has done of their first steps
     * @description Worked out from what is there, so a step is done wherever it was done
     */
    get: operations["getFirstSteps"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/last-visit": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * What was done since a time, and what it cost
     * @description What waits and what goes on is in the numbers of the menu. The app knows when the person was last here
     */
    get: operations["getSinceLastVisit"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/inbox": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Decisions and news of all items that the person may see
     * @description Open cards, those that were answered in the last 26 hours, and what happens to the items now. The app sorts them into its groups. Ask again after an event about a decision, an item, a stage run or a job
     */
    get: operations["getInbox"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/usage": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** What the tools of the person used, and the month of an app */
    get: operations["getUsage"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/attachments": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** What is attached to an item, or kept by the person who asks */
    get: operations["listAttachments"];
    put?: never;
    /**
     * Attach a file
     * @description The body is the file itself, at most 25 MB. A larger one is refused before it is read. Ending the request keeps nothing. Sent twice: the same file on the same item is attached once
     */
    post: operations["attachFile"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/attachments/link": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Attach a web address, or an idea, a ticket or a release by its number
     * @description Sent twice: the same link on the same item is attached once
     */
    post: operations["attachLink"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/attachments/{id}": {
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
    post?: never;
    /** Remove it, with the content of the file */
    delete: operations["removeAttachment"];
    options?: never;
    head?: never;
    /** Say whether the agent may read it, or move what a person kept to an item */
    patch: operations["changeAttachment"];
    trace?: never;
  };
  "/attachments/{id}/file": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** The file itself */
    get: operations["getAttachedFile"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/chats": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists the own chats, the newest first */
    get: operations["listChats"];
    put?: never;
    /** Begins a chat with its first message */
    post: operations["createChat"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/chats/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Reads a chat */
    get: operations["getChat"];
    put?: never;
    post?: never;
    /**
     * Deletes a private chat with its messages and files
     * @description A chat that belongs to an app can only be taken off the list
     */
    delete: operations["deleteChat"];
    options?: never;
    head?: never;
    /** Gives a chat another name, or takes it off the list */
    patch: operations["changeChat"];
    trace?: never;
  };
  "/chats/{id}/messages": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Lists the messages of a chat, the oldest first */
    get: operations["listMessages"];
    put?: never;
    /**
     * Writes a message
     * @description A key or password in the text is covered before it is saved. Files that
     *     the person kept for this message move to the chat.
     */
    post: operations["createMessage"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/messages/{id}": {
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
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /** Changes the text of the own last message */
    patch: operations["changeMessage"];
    trace?: never;
  };
  "/chats/{id}/move": {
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
    /**
     * Moves a private chat to an app
     * @description Everybody who works in the app can then read the whole chat and its files.
     *     This cannot be taken back.
     */
    post: operations["moveChat"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/messages/{id}/stop": {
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
    /** Stops the agent that reads a message */
    post: operations["stopMessage"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/messages/{id}/again": {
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
    /**
     * Lets a message be read once more
     * @description Only for a message that was stopped or got no answer.
     */
    post: operations["readMessageAgain"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/messages/{id}/wish": {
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
    /**
     * Says yes or no to a wish, or reads it another way
     * @description Only a yes makes something. Then the ticket or the idea starts, or the
     *     person who decides gets a card when this person may not start work.
     */
    post: operations["answerWish"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/messages/take": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Gives the next message to the runner
     * @description Only messages of the person who is signed in.
     */
    post: operations["takeMessage"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/messages/waiting": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Says whether a message waits for an answer
     * @description Only messages of the person who is signed in. The runner asks this first,
     *     so that no coding tool is touched while nobody wrote anything.
     */
    get: operations["messageWaits"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/messages/{id}/progress": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Says what an agent has found so far in the code
     * @description With the token of the message, while the agent reads.
     */
    put: operations["reportReading"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/messages/{id}/answer": {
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
    /**
     * Hands in what the agent found
     * @description With the token of the message. Sent twice, the first one stays.
     */
    post: operations["answerMessage"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists the names and roles of all people */
    get: operations["listPeople"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people/details": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists all people with their role, status and last activity */
    get: operations["listPeopleDetails"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people/{id}": {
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
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /**
     * Changes the role or the apps of a person
     * @description Nobody changes their own role. The last Owner and the last Lead keep
     *     theirs. Only an Owner makes an Owner, or changes one.
     */
    patch: operations["changePerson"];
    trace?: never;
  };
  "/people/{id}/holds": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /**
     * Says what a person holds, and who could take it over or stand in
     * @description Everybody may ask about themselves
     */
    get: operations["getPersonHolds"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people/{id}/stand-in": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Lets somebody decide too while a person is away
     * @description Everybody may do this for themselves
     */
    put: operations["setStandIn"];
    post?: never;
    /** Ends the time away */
    delete: operations["endStandIn"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people/{id}/deactivate": {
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
    /** Signs a person out everywhere and gives what they hold to somebody */
    post: operations["deactivatePerson"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people/{id}/reactivate": {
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
    /** Lets a person sign in again. What was handed over stays where it is */
    post: operations["reactivatePerson"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people/{id}/invitation": {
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
    /** Sends an invitation again, also to somebody who said no */
    post: operations["inviteAgain"];
    /** Takes an invitation back */
    delete: operations["cancelInvitation"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people/invites": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Writes down whom to invite, each with a role
     * @description They are there as invited, and can do nothing before they join. No email
     *     is sent from a server on one computer. Who was invited before with the
     *     same role stays as they are.
     */
    post: operations["invitePeople"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists the names of all apps */
    get: operations["listApps"];
    put?: never;
    /**
     * Makes an app of code that was looked at
     * @description Nothing is made before this. No agent begins in the new app until
     *     somebody has seen which tool and model will work.
     */
    post: operations["createApp"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/organisation": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Reads the general settings of the organisation */
    get: operations["readOrganisation"];
    /**
     * Names the organisation, and makes it when there is none yet
     * @description The first step of Setup. A new name needs Edit on Settings. What a person
     *     mostly does is kept for themselves only and gives them no rights.
     */
    put: operations["setUpOrganisation"];
    post?: never;
    /**
     * Deletes everything that is kept about the organisation
     * @description Only for an Owner, who sends its name. Agents have to be stopped. Code in
     *     repositories stays.
     */
    delete: operations["deleteOrganisation"];
    options?: never;
    head?: never;
    /**
     * Changes the general settings
     * @description Needs Edit on Settings. What is left out stays.
     */
    patch: operations["changeOrganisation"];
    trace?: never;
  };
  "/organisation/offer": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Asks somebody to become the Owner in the place of the person
     * @description Only for an Owner. Nothing changes until the other person accepts.
     */
    post: operations["offerOwnership"];
    /** Takes the question back */
    delete: operations["takeBackOwnership"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/organisation/offer/answer": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Accepts or declines to become the Owner
     * @description Only for the person who is asked. When they accept, the person who asked
     *     becomes an Admin.
     */
    post: operations["answerOwnership"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/organisation/export": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Gives everything as Markdown and JSON
     * @description Only for an Owner. A zip file. Passwords and keys are not kept by the
     *     server, so none are in it.
     */
    get: operations["exportOrganisation"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/move": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Says where the data lives, and how far a move is
     * @description On a computer that uses a team server, the small server of the app answers
     *     this itself.
     */
    get: operations["readMove"];
    put?: never;
    /**
     * Begins to move the organisation to a new team server
     * @description Only for an Owner, and only on this computer. The address has to begin with
     *     https, or be on the same computer. Agents stop first. Nothing can be
     *     changed here until the move is over or breaks off.
     */
    post: operations["startMove"];
    /**
     * Breaks a move off
     * @description The other side empties itself, and work goes on here.
     */
    delete: operations["breakOffMove"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/move/sign-in": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Begins to prove that the Owner can sign in on the team server */
    post: operations["proveSignIn"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/move/sign-in/finish": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Takes the link that a sign-in ended with */
    post: operations["provenSignIn"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/move/finish": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Switches over to the team server
     * @description Only when the Owner has proven that they can sign in there. From then on
     *     the data on this computer can only be read.
     */
    post: operations["finishMove"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/move/back": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Moves the organisation from the team server to this computer
     * @description Only for an Owner. The small server of the app does it: it copies, compares,
     *     and only then the team server is closed for changes.
     */
    post: operations["startMoveBack"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/move/old-data": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /**
     * Deletes what stayed on this computer after a move
     * @description For whoever uses this computer. It cannot be undone.
     */
    delete: operations["deleteOldData"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/arrival": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Says how far an arrival is, and keeps it alive */
    get: operations["readArrival"];
    put?: never;
    /**
     * Lets an organisation move into an empty team server
     * @description Needs the set-up code of the server and no session. The code counts as used
     *     only when the move has succeeded.
     */
    post: operations["beginArrival"];
    /** Empties the team server again */
    delete: operations["breakOffArrival"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/arrival/files/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Brings one attached file */
    put: operations["bringFile"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/arrival/records": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Brings everything else, one entry in each line */
    put: operations["bringRecords"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/arrival/finish": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Opens the team server with what arrived
     * @description Needs a session on the team server, of the Owner who moves.
     */
    post: operations["finishArrival"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/departure": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Says how far a departure is, and keeps it alive */
    get: operations["readDeparture"];
    put?: never;
    /**
     * Lets an organisation leave a team server
     * @description Only for an Owner. Agents stop, and nothing can be changed until the move
     *     is over or breaks off.
     */
    post: operations["beginDeparture"];
    /** Lets people on the team server go on */
    delete: operations["breakOffDeparture"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/departure/files/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Gives one attached file */
    get: operations["takeFile"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/departure/records": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Gives everything else, one entry in each line
     * @description The last line holds the sums.
     */
    get: operations["takeRecords"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/departure/finish": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Closes the team server for changes, because the data is elsewhere */
    post: operations["finishDeparture"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sign-in/code": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Lets an Owner in with a code that was made on the server itself
     * @description Needs no session. The code works once. Activity shows it.
     */
    post: operations["signInWithCode"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tool-checks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Says which coding tools work on the computer of the person
     * @description Only what was looked up since the server started. Empty before that.
     */
    get: operations["listToolChecks"];
    put?: never;
    /**
     * Lets the runner of the person look for their coding tools
     * @description The runner tries each with a tiny task. A tool that is being checked is
     *     not asked twice.
     */
    post: operations["checkTools"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tool-checks/take": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Gives the runner the tools that its person wants to have checked */
    post: operations["takeToolChecks"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tool-checks/{tool}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        tool: string;
      };
      cookie?: never;
    };
    get?: never;
    /** Says what the runner found out about a tool */
    put: operations["reportToolCheck"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/open": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    /** Says whether the person has the result of a ticket open */
    get: operations["getOpening"];
    put?: never;
    /**
     * Starts the result of a ticket on the computer of the person
     * @description In a closed space, with the commits that the ticket has now. A person has
     *     one result open. Another one takes its place. Nothing is kept: a new start
     *     of the server forgets it.
     */
    post: operations["openResult"];
    /** Ends what was started */
    delete: operations["closeResult"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/open/message": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Plays a recorded message of a payment service to the open result */
    post: operations["playMessage"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/openings/take": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Gives the runner the next result to open or to end for its person */
    post: operations["takeOpening"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/openings/{id}/report": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    /** Says how far the start of a result is */
    put: operations["reportOpening"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/new-product/work": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Says what will work on a new product, and what its first ticket may cost
     * @description Asked before there is an app. With models of its own choice, it says what
     *     those would cost. Nothing is kept.
     */
    get: operations["getNewProductWork"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/new-product": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Says yes to the suggestion for a new product
     * @description The runner of the person makes the folder, with a first commit on this
     *     computer. Then the app, its first idea and, without a starter, the ticket
     *     that builds the base are there. Look at the connection to follow it.
     */
    post: operations["beginProduct"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/connections": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Lets the runner of the person look at a folder or an address
     * @description Only code looks at it, no model. Nothing is kept until an app is made of
     *     it: a new start of the server forgets it.
     */
    post: operations["connectCode"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/connections/take": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Gives the runner the next thing to do for its person */
    post: operations["takeConnection"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/connections/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    /** Says what was found and how it started */
    get: operations["getConnection"];
    put?: never;
    /** Asks for the next step with what was found */
    post: operations["goOnConnecting"];
    /** Forgets what was found, and ends what was started */
    delete: operations["forgetConnection"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/connections/{id}/report": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    /** Says what the runner found or did */
    put: operations["reportConnection"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tools-here": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Says which coding tools the runner can give work to */
    put: operations["reportToolsHere"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/merge-queue": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /**
     * Lists what of an app is merged now, what waits, and what did not work
     * @description One ticket is merged after the other, each with main as it is then. No
     *     release is needed for it.
     */
    get: operations["getMergeQueue"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/first-work": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    /**
     * Says which tool and model will work in an app, and what it may cost
     * @description With models of its own choice, it says what those would cost. Nothing is kept.
     */
    get: operations["getFirstWork"];
    put?: never;
    /**
     * Lets the agents begin in an app
     * @description Until then no job of the app is given out. Refused when something else
     *     would work than what the person saw.
     */
    post: operations["agreeFirstWork"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/map": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Says what reading the code would take, and what is known of it */
    get: operations["getCodeMap"];
    put?: never;
    /** Says yes to a map, and keeps it for every agent */
    post: operations["keepCodeMap"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/map/read": {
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
    /**
     * Lets an agent read the code of an app for a first map
     * @description It answers in a chat of its own. Nothing is kept before a yes to the map.
     */
    post: operations["readCode"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/repositories": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists the repositories of all apps */
    get: operations["listRepositories"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/repositories/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    /** Reads a repository of an app */
    get: operations["getRepository"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/access": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Changes what roles may do with features
     * @description Needs Edit on People and permissions. Nobody except the Owner changes a
     *     role that they have themselves, and nobody changes the Owner.
     *     Turning a feature off also turns off what depends on it. Turning on
     *     something that depends on a feature also gives View of that feature.
     *     The changes are made one after the other, all or none. They work at
     *     once for everyone with the role.
     */
    put: operations["changeAccess"];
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
    /**
     * Lists the events after a number, the oldest first
     * @description At most 1000 at a time. Ask again after `last` until it is the latest.
     */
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
    /**
     * Sends new events as they happen
     * @description WebSocket. Each message is an Event. With after, the missed events come first, then the new ones, without a gap and each once. A browser cannot set headers here. It offers two protocols instead: asmodeus, and bearer. followed by the session. The server chooses asmodeus.
     */
    get: operations["watchEvents"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/runs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Lists what agents do now, and what ended in the last hour
     * @description With an item, it lists everything of the current stages of this item, also what ended earlier. A merge is not in it, because no agent does it
     */
    get: operations["listRuns"];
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
    /** Lists the ideas */
    get: operations["listIdeas"];
    put?: never;
    /** Writes a new idea. Work begins with the command start */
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
    /** Reads an idea */
    get: operations["getIdea"];
    put?: never;
    post?: never;
    /**
     * Deletes the draft of an idea with its files
     * @description Only for a draft. Nobody but its owner ever saw it
     */
    delete: operations["deleteDraft"];
    options?: never;
    head?: never;
    /** Changes fields of an idea */
    patch: operations["changeIdea"];
    trace?: never;
  };
  "/idea-progress": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** How far the ideas are, and how many are being prepared */
    get: operations["listIdeaProgress"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/ideas/{id}/conversation": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Reads messages, events and decisions of an idea, the oldest first */
    get: operations["getIdeaConversation"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/ideas/{id}/messages": {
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
    /**
     * Asks about an idea, or tells its agents or its owner something
     * @description A question is answered by an agent that can only read. An instruction goes to every agent that works on the idea or will, and needs the right to steer them. A message to the owner reaches their Inbox
     */
    post: operations["writeAboutIdea"];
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
    /** Lists the tickets */
    get: operations["listTickets"];
    put?: never;
    /** Writes a new ticket. Work begins with the command start */
    post: operations["createTicket"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/ticket-progress": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** How far each ticket is that is being worked on */
    get: operations["listTicketProgress"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/origin": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Suggests the ticket that a bug came from
     * @description Code compares the files and checks that the text names with those of
     *     tickets that are in main. A person confirms it.
     */
    post: operations["findTicketOrigin"];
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
    /** Reads a ticket */
    get: operations["getTicket"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /** Changes fields of a ticket */
    patch: operations["changeTicket"];
    trace?: never;
  };
  "/tickets/{id}/conversation": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Reads messages, events and decisions of a ticket, the oldest first */
    get: operations["getTicketConversation"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/checks": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** The checks of a ticket, each with its proof */
    get: operations["getChecks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/checks/pictures/{picture}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        picture: string;
      };
      cookie?: never;
    };
    /** A picture that the tests of this ticket made */
    get: operations["getCheckPicture"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/changes": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** What a ticket has changed, without the lines */
    get: operations["getChanges"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/conflict": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** The places that both a ticket and main have changed */
    get: operations["getConflict"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/changes/file": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** The changed lines of one file */
    get: operations["getChangedFile"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/messages": {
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
    /**
     * Asks about a ticket, or tells its agents something
     * @description A question is answered by an agent that can only read. An instruction goes to every agent that works on the ticket or will, and needs the right to steer them
     */
    post: operations["writeAboutTicket"];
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
    /** Lists the releases */
    get: operations["listReleases"];
    put?: never;
    /** Writes a new release */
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
    /** Reads a release */
    get: operations["getRelease"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /** Changes fields of a release */
    patch: operations["changeRelease"];
    trace?: never;
  };
  "/releases/{id}/history": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Lists who changed what in a release, the newest first */
    get: operations["getReleaseHistory"];
    put?: never;
    post?: never;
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
    /** Lists the tasks of a ticket */
    get: operations["listTasks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/tickets/{id}/agreements": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Lists the agreements between repositories that the tasks of a ticket are built to */
    get: operations["listTicketAgreements"];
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
    /** Reads a task */
    get: operations["getTask"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /**
     * Changes fields of a task
     * @description Allowed when: no agent has begun the task. Two tasks that change the same file
     *     have to wait for one another, no task waits for itself, and the task that
     *     settles an agreement comes first.
     */
    patch: operations["changeTask"];
    trace?: never;
  };
  "/commands/start": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Starts an idea or a ticket, or goes on with it
     * @description Allowed when: the idea is a draft, new, declined or cancelled, or it is done
     *     because only a part of the way was wanted. A ticket is ready for its plan or
     *     cancelled.
     *     Voids: nothing.
     *     Sent twice: nothing happens when the work already runs.
     */
    post: operations["start"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/decide": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Answers a decision
     * @description Allowed when: the card is open, the person has one of its roles or stands in
     *     as Owner, and the versions are those of the card. Nobody decides about their
     *     own work as long as somebody else may. If nobody else may, the Owner decides
     *     with a note that says why.
     *     Voids: nothing.
     *     Sent twice: the first answer again, also when somebody else was faster.
     */
    post: operations["decide"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/send-back": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Sends work back with what has to change
     * @description Allowed when: the same as for decide.
     *     Voids: the yes of this gate, and of later gates that cover the same versions.
     *     Sent twice: the first answer again, also when somebody else was faster.
     */
    post: operations["sendBack"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/run-checks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Runs the tests of a ticket again
     * @description Allowed when: its code is built and reviewed, it is not in main, and nothing
     *     works on it. Its repositories have tests.
     *     Voids: an open card for Try and accept. It comes back when the tests ended.
     *     No model works, so it costs nothing. If a test fails, the ticket goes back
     *     to the build like after any other failed test.
     *     Sent twice: nothing happens.
     */
    post: operations["runChecks"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/check-by-hand": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Says that a person tried a check, and it is right
     * @description Allowed when: the code that the person tried is still the code of the
     *     ticket, and it is not in main. Only for the owner of the ticket and the
     *     roles that decide Try and accept.
     *     Voids: nothing. New code takes it back.
     *     Sent twice: nothing happens.
     */
    post: operations["checkByHand"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/comment": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Writes a comment on a line of the code of a ticket
     * @description Allowed when: the ticket is not in main, and the file was changed by it.
     *     For everybody who may change tickets, and its owner.
     *     An agent that works on it reads the comment at its next checkpoint.
     *     Otherwise it waits and goes along when the ticket is sent back.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["comment"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/settle-finding": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Gives a finding of a review to the agent, or dismisses it
     * @description Allowed when: the finding is of the latest review, and the ticket is not in
     *     main. For everybody who may change tickets, and its owner.
     *     What is given waits and goes along when the ticket is sent back. What is
     *     dismissed needs a reason, and is not raised again.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["settleFinding"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/change-rules": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Lets a proposed text of a file with rules into the code
     * @description Allowed when: the text is the one that the person has seen, the code is
     *     still the code of the ticket, its card for Try and accept is open, and the
     *     person may approve protected files and did not write the code.
     *     Voids: the open card. The runner puts the text in, outside the closed
     *     space and without an agent. Then tests and review run, and it asks again.
     *     Sent twice: nothing happens.
     */
    post: operations["changeRules"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/check-conflict": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Runs types and tests with a conflict that a person settled by hand
     * @description Allowed when: the card of the conflict is open and nobody has signed it, no
     *     other check of it runs, the person may decide it, and there is a text
     *     without conflict marks for each of its files.
     *     Voids: nothing. Nothing is saved either. When the check has passed, the card
     *     has one more answer, and only that answer puts the texts into the ticket.
     *     Sent twice: nothing happens.
     */
    post: operations["checkConflict"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/take-back": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Takes back a decision, a merged ticket, a check by hand or a remark
     * @description Allowed when: a decision was signed by this person less than 10 seconds ago
     *     and has not taken effect, or a ticket is in main and not released, or a
     *     check was passed by hand and its ticket is not in main, or a comment or a
     *     settled finding of this person has not gone to an agent yet. What was
     *     dismissed can be taken back until the ticket is in main.
     *     Voids: nothing. For a ticket, the opposite change is made, tested and tried.
     *     Sent twice: nothing happens.
     */
    post: operations["takeBack"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/start-now": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Lets a decision take effect before its 10 seconds are over
     * @description Allowed when: this person decided it, and it has not taken effect yet.
     *     Voids: nothing more than the decision itself does.
     *     Sent twice: nothing happens.
     */
    post: operations["startNow"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/pass-on": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Passes an open card on to somebody who may decide it too
     * @description Allowed when: this person may decide the card, and so may the other one.
     *     The card then waits for the other person and no longer for this one, who
     *     may still decide it.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["passOn"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/remind": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Reminds this person of an open card later
     * @description Allowed when: this person may decide the card. The card stays where it
     *     is. One reminder for each person: a new time takes the place of the old.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["remind"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/cancel": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Cancels an idea or a ticket, or stops a task
     * @description Allowed when: any time before the merge starts. An idea that has not
     *     started is declined instead.
     *     Voids: open cards and jobs. The branch is kept. Tickets of an idea that are
     *     in main stay there.
     *     Sent twice: nothing happens.
     */
    post: operations["cancel"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/pause": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Pauses work
     * @description Allowed when: the work is open. During a merge it waits for the end.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["pause"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/continue": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Goes on with paused or stopped work from its last commit
     * @description Allowed when: the work is open, or a task is stopped.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["continueWork"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/pause-all": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Pauses the agents of all computers
     * @description Allowed when: always. Merges that have begun end first.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["pauseAll"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/continue-all": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Lets the agents of all computers go on
     * @description Allowed when: always. What was paused by itself stays paused.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["continueAll"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/hand-off": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Moves a run to another model or coding tool
     * @description Allowed when: an agent has begun the job on a computer of the person, and
     *     it does not wait for an answer. The step that runs is ended and saved. The
     *     same tool keeps the conversation, another one starts from a handover.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["handOff"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/hand-off": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** The models that a run can be moved to */
    get: operations["getHandOffChoices"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/strategies": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** How careful the work on an app can be */
    get: operations["listStrategies"];
    put?: never;
    /**
     * Makes an own strategy from another one
     * @description No app follows it until one is moved to it
     */
    post: operations["copyStrategy"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/strategies/{key}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Changes a strategy
     * @description Work that runs keeps what it started with
     */
    put: operations["changeStrategy"];
    post?: never;
    /**
     * Deletes an own strategy
     * @description Refused while an app or an idea follows it
     */
    delete: operations["deleteStrategy"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/strategies/{key}/reset": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Brings a built-in strategy back to its first form */
    post: operations["resetStrategy"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/default-strategy": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Sets which strategy new apps start in */
    put: operations["setDefaultStrategy"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/details": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** All apps with their code, which calls which, and when something last happened */
    get: operations["listAppDetails"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Changes the name, the key and where the documents of an app live
     * @description Tickets keep the number they have. A new key is for later ones
     */
    put: operations["changeApp"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/archived": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Archives or restores an app
     * @description Agents stop at a safe point, nothing new starts, and nothing in the app can be changed until it is restored
     */
    put: operations["archiveApp"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/repositories": {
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
    /** Adds repositories that were looked at to an app */
    post: operations["addRepositories"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/repositories/{repositoryId}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        repositoryId: string;
      };
      cookie?: never;
    };
    get?: never;
    /** Corrects the languages of a repository and how it runs */
    put: operations["changeRepository"];
    post?: never;
    /**
     * Takes a repository out of its app
     * @description Its code stays as it is. It is refused while a ticket works in it, and for the last one
     */
    delete: operations["takeOutRepository"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/calls": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    /** Takes over what a new look found about which repository calls which */
    put: operations["changeCalls"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/repositories/{repositoryId}/test-environment": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        repositoryId: string;
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Says yes to an address where a test environment of a service answers
     * @description It answers when a person opens a result and the service cannot run on their computer. Agents never reach it
     */
    put: operations["nameTestEnvironment"];
    post?: never;
    /** Takes the yes for that address back */
    delete: operations["forgetTestEnvironment"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/app-requests": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Asks those who make apps for a new one */
    post: operations["requestApp"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/strategy": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Moves an app to another strategy
     * @description Work that runs keeps the one it started with
     */
    put: operations["moveApp"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/providers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * The coding tools of the organisation, with their models and who is connected
     * @description Which agents use a model, and where they move, is worked out for the computer of who asks. Of other people it says only whether they are connected, never an account
     */
    get: operations["listProviders"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/providers/{key}/reminders/{personId}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
        personId: string;
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Asks a person to sign in to a coding tool
     * @description It stands in their inbox until they are connected. Asked twice, the first one stays
     */
    put: operations["remindToSignIn"];
    post?: never;
    /** Takes the question to sign in back */
    delete: operations["takeBackReminder"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/provider-rules": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** What the organisation sets for the coding tools */
    get: operations["getProviderRules"];
    /**
     * Sets the rules for the coding tools
     * @description Work that runs goes on. What starts later follows the new rules
     */
    put: operations["setProviderRules"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/take-over": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Gives the code of a job to a person
     * @description Allowed when: the job changes a repository, has begun, and is on a
     *     computer of the person. The agent ends its step and saves its work first.
     *     Voids: nothing.
     *     Sent twice: the folder is opened once more, also in another program.
     */
    post: operations["takeOver"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/ask-owner": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Asks the person who has a run whether they still work on it
     * @description Allowed when: somebody else has the job, and it has not ended.
     *     Voids: nothing.
     *     Sent twice: the first question stays.
     *     The question stands in the Inbox of that person, until the run ends or
     *     goes to somebody else.
     */
    post: operations["askOwner"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/test-by-hand": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Runs the tests on the work of a person
     * @description Allowed when: the person has the job.
     *     Voids: nothing.
     *     Sent twice: they run again.
     */
    post: operations["testByHand"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/hand-back": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Gives a job back to its agent, or says that it is finished
     * @description Allowed when: the person has the job. Finishing while a test fails needs a
     *     reason. A change of a protected file waits for a yes of somebody else.
     *     Voids: the open cards of the job.
     *     Sent twice: nothing happens.
     */
    post: operations["handBack"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/change-document": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Saves a document that a person changed
     * @description Allowed when: any time. A change to a signed version starts the next version.
     *     Voids: every yes that covers the old text. Running jobs finish, and their
     *     result is held as out of date. Waiting merges stop.
     *     Sent twice: the first answer again.
     *     The points of requirements are read from the text. A number is never used
     *     again.
     *     When somebody else saved first, nothing is saved and both versions come back.
     */
    post: operations["changeDocument"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/comment-on-document": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Writes a comment on words of a document
     * @description Allowed when: the words are in the document. For everybody who may read it.
     *     The comment stays on its words while the text around them changes. It can
     *     say that these words are not right.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["commentOnDocument"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/answer-comment": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Answers a comment on a document
     * @description Allowed when: any time. For everybody who may read the document.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["answerComment"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/comment-on-screen": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Pins a comment to a place on a screen
     * @description Allowed when: the screen has a file for this state. For everybody who may see
     *     designs.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["commentOnScreen"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/change-screen-comment": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Answers, hands on, resolves, changes or deletes a comment on a screen
     * @description Allowed when: exactly one thing is asked for. Everybody who may see designs can
     *     answer and hand on. Only who wrote it changes or deletes it. Resolving is for
     *     who wrote it, who it was handed to, and who may edit designs. Giving it to
     *     the agent is for who may edit designs.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["changeScreenComment"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/request-screen-change": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Asks for a change of a screen that is through its gate
     * @description Allowed when: the idea of the screen is still being worked on, and no card about
     *     it is open. While one is open, that card is sent back instead.
     *     A signed version stays as it is. The change starts the next one.
     *     Voids: the yes to the screens of the idea.
     *     Sent twice: nothing happens.
     */
    post: operations["requestScreenChange"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/ask-designer": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Asks the Designer to draw or change screens of an idea
     * @description Allowed when: the idea is still being worked on and has a screen map.
     *     Voids: nothing. What is drawn for it does, as with a file that changed.
     *     Sent twice: nothing happens.
     */
    post: operations["askDesigner"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/change-screen-text": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Changes one text on a drawn screen by hand
     * @description Allowed when: the file is still the one that was looked at. Who changes a text
     *     is an author of the screen until somebody has signed it.
     *     Voids: the yes to the screen, unless this state was drawn after the yes.
     *     Sent twice: nothing happens.
     */
    post: operations["changeScreenText"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/undo-drawing": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Takes back one change of drawn screens as a whole
     * @description Allowed when: none of its files changed since, and no yes was given for it.
     *     Voids: the same as the change itself.
     *     Sent twice: nothing happens.
     */
    post: operations["undoDrawing"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/want": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Says that a person wants an idea too, or no longer
     * @description Allowed when: the idea is new. For everybody who sees it.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["wantIdea"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/decline": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Says that a new idea is not going ahead
     * @description Allowed when: the idea is new. For who may start an idea.
     *     Voids: the open decision whether to start it.
     *     Sent twice: nothing happens.
     *     Whose idea it is sees the reason in the Inbox.
     */
    post: operations["declineIdea"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/bring-document": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Hands in requirements, a screen map or a list of tickets that a person wrote
     * @description Allowed when: the stage that would write the document has not begun, and the
     *     strategy of the app has that stage.
     *     The agent of the stage checks the document and names what is missing. It
     *     does not write it again. With requirements there is no discovery.
     *     Voids: nothing.
     *     Sent twice: the first answer again.
     */
    post: operations["bringDocument"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/send-idea": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Sends the draft of an idea on
     * @description Allowed when: the idea is a draft and has a problem. For its owner.
     *     Who may start work starts it. For everybody else it becomes a suggestion:
     *     whoever decides about new ideas gets a card, and nothing runs until then.
     *     Voids: nothing.
     *     Sent twice: the first answer again.
     */
    post: operations["sendIdea"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/reopen": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Opens a declined or cancelled idea again
     * @description Allowed when: the idea is declined, and is new again; or cancelled, and
     *     goes on where it was, with the tickets and tasks that ended with it. For
     *     who may start an idea.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["reopenIdea"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/promote": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Makes a product of a prototype
     * @description Allowed when: the idea or ticket is finished, its code stays on its own
     *     branch, and nobody has promoted it yet. For who may see it and write
     *     ideas. It becomes a new idea, which goes the way of the strategy: the
     *     requirements are written from the code, and nothing gets into main before
     *     its tests, its review and a yes of a person.
     *     Who may start work starts it. For everybody else it becomes a suggestion.
     *     Voids: nothing.
     *     Sent twice: the first answer again.
     */
    post: operations["promote"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/release-step": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Goes on with a release, opens it again, marks it as released or cancels it
     * @description Allowed when: it is on hold (go_on, for who decides about releases), ready
     *     or cancelled (reopen), ready (released), or none of its tickets is in main
     *     (cancel).
     *     reopen: a release that is ready needs a reason and somebody who decides
     *     about releases. A cancelled one gets back its tickets that are in no
     *     other release.
     *     released: a person says that it is out. Its tickets become released.
     *     Nothing is deployed.
     *     cancel: its tickets go back to no release, and their work goes on.
     *     Voids: the open question if the release is ready.
     *     Sent twice: the first answer again.
     */
    post: operations["stepRelease"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/releases/{id}/note": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /**
     * Reads the release note, one line for each ticket
     * @description A line that nobody wrote yet is a draft of the app, made from the ticket.
     *     A ticket that leaves the release takes its line along.
     */
    get: operations["getReleaseNote"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/word-note": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Lets a small model word the release note
     * @description Allowed when: the release has tickets and is not over, and somebody has said
     *     yes to the first work in its app. Lines that a person wrote stay as they are.
     *     The app does this by itself when all tickets of the release are in main.
     *     Voids: nothing.
     *     Sent twice: the first answer again.
     */
    post: operations["wordNote"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/releases/{id}/go-live": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /**
     * Reads what a person still has to do before people can use the app
     * @description Made from what is known about the app: how it runs, its database and the
     *     names of its settings. Asmodeus does none of it. What was done once counts
     *     for the later releases of the app too.
     */
    get: operations["getGoLive"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/mark-todo": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Says that a step before people can use the app is done or not needed
     * @description Allowed when: the release is ready to release or released, and the person may
     *     change it. Somebody has to be named for the step "on_call".
     *     Voids: nothing.
     *     Sent twice: the first answer again.
     */
    post: operations["markTodo"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/merge-order": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Changes the order in which waiting tickets are merged
     * @description Allowed when: the person plans releases. What is being merged stays first.
     *     A ticket that is not named comes after the others.
     *     Voids: nothing.
     *     Sent twice: the first answer again.
     */
    post: operations["changeMergeOrder"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/archive": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Takes an idea out of the lists, or brings it back
     * @description Allowed when: the idea has started and is not cancelled. For who may
     *     change it. Work and decisions go on.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["archiveIdea"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/resolve-comment": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Marks a comment on a document as resolved, or opens it again
     * @description Allowed when: any time. For who wrote it, and who may change the document.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["resolveComment"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/suggest-change": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Suggests changes in the text of a document
     * @description Allowed when: the parts are in the document. For everybody who may read it.
     *     The text stays as it is until somebody accepts.
     *     Voids: nothing.
     *     Sent twice: nothing happens.
     */
    post: operations["suggestChange"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/answer-suggestion": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Accepts or rejects a suggestion
     * @description Allowed when: it is open and the part has not changed since. For everybody
     *     who may change the document.
     *     Voids: when accepted, the same as a change of the document.
     *     Sent twice: nothing happens.
     */
    post: operations["answerSuggestion"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/hand-in": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Hands in the result of a job
     * @description Allowed when: the job runs, and token and delivery number are right. The
     *     runner needs the current rules.
     *     Voids: nothing, unless it changes a document. Then the same as for change
     *     document. A result that is out of date changes no document.
     *     Sent twice: the first answer again.
     */
    post: operations["handIn"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/ask": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Asks a person, and waits for the answer
     * @description Allowed when: the job runs, and token and delivery number are right.
     *     Voids: nothing.
     *     Sent twice: the same card.
     */
    post: operations["ask"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/blocked": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Says that the agent cannot go on
     * @description Allowed when: the job runs, and token and delivery number are right.
     *     Voids: nothing.
     *     Sent twice: the same card.
     */
    post: operations["blocked"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/commands/broke-off": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Says that a delivery ended without a result
     * @description Allowed when: token and delivery number are right. Also for a job that was
     *     cancelled, because what it used still counts.
     *     Voids: nothing. The job stays with its computer, which gets it again as a
     *     new delivery. Only crashes are counted. After more than three, a card asks
     *     a person.
     *     Sent twice: the first answer again.
     */
    post: operations["brokeOff"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/decision-rules/{kind}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        kind: components["schemas"]["DecisionKind"];
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Changes who may take a kind of decision in an app
     * @description At least one role stays. The open cards of the app follow at once.
     *     Nobody except the Owner gives a decision to a role that they have
     *     themselves, or takes it from it.
     */
    put: operations["changeDecisionRule"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/ai-team": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    /**
     * The agents of an app, and the model for each size of work
     * @description Models, skills, instructions and tools are left out for who may not see them.
     */
    get: operations["aiTeam"];
    /**
     * Sets how the agents of an app work
     * @description New tasks use it, running ones keep what they have. Each part that changes needs its own right.
     */
    put: operations["setAiTeam"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/ai-team/price": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * What a ticket would cost with changes that are not saved
     * @description Nothing is changed.
     */
    post: operations["priceAiTeam"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/agents": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Makes a draft of an own agent
     * @description Only its maker sees it, and no work goes to it.
     */
    post: operations["makeAgent"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/agents/{key}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /**
     * Throws a draft away
     * @description Only its maker can. An agent that was added is turned off instead.
     */
    delete: operations["throwAgentAway"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/agents/{key}/add": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Adds a draft, or asks for it
     * @description Whoever may change instructions, and all else that differs, adds it. For anybody else it asks those who may.
     */
    post: operations["addAgent"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/ai-team/words": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Asks an agent to change or to try instructions
     * @description The answer comes into the chat of the message. Nothing is saved.
     */
    post: operations["askAboutInstructions"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    /**
     * The pages that people and agents of an app read
     * @description Folders, pages without their text, and what agents looked for and did not find.
     */
    get: operations["readKnowledge"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge/folders": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Makes a folder */
    post: operations["makeFolder"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge/folders/{folderId}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        folderId: string;
      };
      cookie?: never;
    };
    get?: never;
    /** Renames or moves an own folder */
    put: operations["changeFolder"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge/pages/{pageId}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        pageId: string;
      };
      cookie?: never;
    };
    /** One page with its text and what is known about it */
    get: operations["readPage"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge/pages/{pageId}/read": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        pageId: string;
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Accepts a page that an agent wrote, or throws it away
     * @description Agents read it only after a yes. Its owner decides, or somebody with the right.
     */
    put: operations["answerPageDraft"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge/pages/{pageId}/comments": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        pageId: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Writes a comment below a page */
    post: operations["commentOnPage"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge/pages/{pageId}/comments/{commentId}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        pageId: string;
        commentId: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /** Deletes an own comment */
    delete: operations["deletePageComment"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge/gaps/{gapId}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        gapId: string;
      };
      cookie?: never;
    };
    get?: never;
    /** Dismisses a gap, brings it back, or asks somebody to write the page */
    put: operations["changeGap"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/knowledge/gaps/{gapId}/draft": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        gapId: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Lets an agent write the page that is missing
     * @description It reads the code. Its text waits for a yes.
     */
    post: operations["draftGap"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/skills": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    /**
     * The skill library of an app
     * @description Drafts are only in the list of their maker.
     */
    get: operations["listSkills"];
    put?: never;
    /**
     * Makes a draft of a skill
     * @description Only its maker sees it, and no agent gets it.
     */
    post: operations["makeSkill"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/skills/{key}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    /**
     * One skill with its text and its versions
     * @description The key is the one of the default, or the id of an own skill.
     */
    get: operations["readSkill"];
    /**
     * Changes an own skill
     * @description Agents use the new text from their next task on.
     */
    put: operations["changeSkill"];
    post?: never;
    /**
     * Deletes an own skill
     * @description It is taken from all agents. Activity can bring it back.
     */
    delete: operations["deleteSkill"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/skills/{key}/off": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Turns a skill off or on
     * @description No agent gets it while it is off. What a stage always needs stays on.
     */
    put: operations["switchSkill"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/skills/words": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Asks an agent to write or change a skill
     * @description The answer comes into the chat of the message. Nothing is saved.
     */
    post: operations["askAboutSkill"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/apps/{id}/tool-rules": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    /** What agents may reach and run in an app */
    get: operations["toolRules"];
    /**
     * Sets what agents may reach and run in an app
     * @description Holds from the next step of every task. The files that are protected everywhere stay protected.
     */
    put: operations["setToolRules"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/take": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Takes the next job for a computer
     * @description Each answer starts a new delivery with a new token. Whatever an older
     *     delivery sends afterwards is refused. A job stays with its computer:
     *     the runner first gets a job that it already has but does not name as
     *     working. So it can simply ask again when an answer was lost, and it can
     *     have several jobs at once. Jobs of paused work are not given out.
     *     A runner whose rules, base instructions or skills are not those of the
     *     server is refused, and the answer names both versions.
     */
    post: operations["takeJob"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/renew": {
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
    /**
     * Keeps a job for longer
     * @description The answer is the job as it is now. If it has an end, the runner stops
     *     the work and keeps the branch. If the work is paused, the runner saves it
     *     and lets the job go. It can ask often: the lease is only written when half
     *     of it is over.
     *     When the lease runs out, the job waits for its computer.
     */
    post: operations["renewJob"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/by-hand": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Lists the jobs that the person has on a computer
     * @description For the runner. It opens the folder of each job, and says what is in it
     */
    post: operations["listJobsByHand"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/by-hand": {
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
    /**
     * Says how the work of a person on a job is
     * @description For the runner of the person who has the job. The answer to the first one has a new token of the job, for its tests
     */
    post: operations["reportByHand"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/messages": {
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
    /**
     * Leaves a message for the agent that works on a job
     * @description The agent reads it at its next checkpoint. Job.messages says when that
     *     was. An agent that is stopped or paused takes no messages.
     */
    post: operations["messageJob"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/documents": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists the documents of an item, without their text */
    get: operations["listDocuments"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/documents/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Reads a document with its text */
    get: operations["getDocument"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/documents/{id}/versions": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Lists the versions of a document, the newest first */
    get: operations["listDocumentVersions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/documents/{id}/versions/{version}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        version: number;
      };
      cookie?: never;
    };
    /** Reads one version of a document */
    get: operations["getDocumentVersion"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/documents/{id}/comments": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Lists the comments on a document, the oldest first */
    get: operations["listDocumentComments"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/documents/{id}/suggestions": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Lists the suggestions for a document, the oldest first */
    get: operations["listSuggestions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/designs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Lists what needs screens, and the drawn screens
     * @description Only ideas that the person may see
     */
    get: operations["getDesigns"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/designs/writes": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Lists what has to be written into docs/design
     * @description For the computer that has the repositories. In the order of writing
     */
    get: operations["listDesignWrites"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/ideas/{id}/design-chat": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** What was said to the Designer about an idea, and what was drawn */
    get: operations["getDesignChat"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/repositories/{id}/designs": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    /**
     * Says which files stand in docs/design of a repository
     * @description For the computer that has the repository. Asks back for the texts that the server does not have. Send them, then this once more
     */
    put: operations["reportDesigns"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/repositories/{id}/designs/texts": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Sends the text of a file in docs/design */
    post: operations["sendDesignText"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/screens/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** A screen with its earlier versions and its comments */
    get: operations["getScreen"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/shown/{key}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
      };
      cookie?: never;
    };
    /**
     * Shows a drawn screen in a closed frame
     * @description Needs no session: a frame cannot send one. The address is the secret. It is given to those who may see the screen
     */
    get: operations["showDesign"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/documents/filed": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Lists the signed documents that belong into a repository
     * @description For the computer that has the repositories. Only of apps with a repository for their documents, and none that waits for an answer to a change made in its file
     */
    get: operations["listFiledDocuments"];
    put?: never;
    /**
     * Says what stands in the files of the documents
     * @description A file that a person changed outside the app becomes suggestions in the
     *     document. Nothing in the document changes by itself. Sent twice, nothing
     *     happens.
     */
    post: operations["reportFiledDocuments"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/decisions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists the decisions about an item */
    get: operations["listDecisions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/decisions/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** Reads a decision */
    get: operations["getDecision"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/stage-runs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists the stage runs of an item */
    get: operations["listStageRuns"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/material": {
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
    /**
     * Everything the runner makes the briefing of a job from
     * @description Changes nothing. The runner says which coding tools can work
     */
    post: operations["getJobMaterial"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/file": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /**
     * The content of an attached file, for the run that reads it
     * @description Only for files that the person allowed. The runner gives it to a run that
     *     writes nothing and has no open network, and to no other.
     */
    get: operations["getJobFile"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/pictures": {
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
    /**
     * Keeps a picture that the tests made
     * @description The body is the file itself: PNG, JPEG or WebP, at most 5 MB. At most 20
     *     for a delivery. The same picture sent twice is kept once.
     */
    post: operations["keepPicture"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/checkpoints": {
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
    /**
     * Keeps what a job has changed so far, after its work was saved
     * @description Sent for each commit that the runner saves. The same commit sent twice is
     *     kept once. Keys and passwords are covered before it is kept.
     */
    post: operations["keepCheckpoint"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/steps": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** The log of a run, the oldest step first */
    get: operations["listRunSteps"];
    put?: never;
    /**
     * Adds steps to the log of a run
     * @description The runner numbers them. A number that is kept already is left out, so
     *     that it can send them again after the connection was lost.
     */
    post: operations["keepRunSteps"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/runs/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /**
     * One run with its checkpoints and its main moments
     * @description The id is that of its job. It is also there after its end
     */
    get: operations["getRun"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}/briefings": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    /** What the agent was told in each delivery of a job */
    get: operations["listBriefings"];
    put?: never;
    /**
     * Keeps the briefing of a delivery before the agent starts
     * @description The same delivery sent twice keeps the first one
     */
    post: operations["keepBriefing"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/costs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Adds up what work has cost, also work that was stopped */
    get: operations["getCosts"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/activity": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * What people decided and which settings they changed
     * @description The newest first. Amounts are left out for people who may not see costs
     */
    get: operations["getActivity"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/activity/{number}/restore": {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Sets a setting to what it was before a change
     * @description It is a change like any other, with an entry of its own
     */
    post: operations["restoreSetting"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/costs/overview": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * The costs of one period, broken down in one way
     * @description The sums of the periods are those of the organisation, also for one app. The rows always add up to their sum. Days, weeks and months are those of the time zone of the organisation
     */
    get: operations["getCostOverview"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/costs/limits": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Sets what an app or the organisation may cost in a month */
    put: operations["setMonthLimit"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/costs/request": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Whether the person has asked to see the costs */
    get: operations["getCostRequest"];
    /**
     * Asks those who set the permissions to show the costs
     * @description It opens nothing by itself. Asked twice, the first one stays
     */
    put: operations["askForCosts"];
    post?: never;
    /** Takes the question back */
    delete: operations["takeBackCostRequest"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/costs/estimate": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * What an idea or a ticket will probably still cost
     * @description Name the item, or the app for the first step of a new idea
     */
    get: operations["getCostEstimate"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sign-in": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Says how people sign in to this server
     * @description Needs no session. A server on one computer names no way: a person who works alone needs no account
     */
    get: operations["getSignIn"];
    put?: never;
    /**
     * Begins to sign in
     * @description Needs no session. The app keeps the secret of the answer. A link brings
     *     the person back to the app, on this computer, and only both together
     *     make a session. The answer never says whether somebody is known here.
     */
    post: operations["startSignIn"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sign-in/finish": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Makes a session out of a link and the secret of the app
     * @description Needs no session. A link works once, for 15 minutes
     */
    post: operations["finishSignIn"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sign-in/back": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * The page to which GitHub or the company account sends a person back
     * @description Needs no session. It leads back to the app
     */
    get: operations["signInBack"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sign-in/link": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * The page that a link by email opens
     * @description Needs no session. Opening it does not use the link up
     */
    get: operations["signInLink"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/open": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * The page that a link in an email opens. It leads to the app
     * @description Needs no session, and says nothing about what it leads to
     */
    get: operations["openPage"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/notifications": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Says what reaches this person, and how */
    get: operations["getNotifications"];
    /** Chooses what reaches this person, and how */
    put: operations["setNotifications"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/notices/take": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Gives this computer what is to pop up on it now
     * @description Each thing pops up once, on one computer. Several at once come as one.
     *     What arrives while the app is in front counts as seen.
     */
    post: operations["takeNotices"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/invitations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Lists the invitations that wait for this person
     * @description Also for a person who has not joined yet
     */
    get: operations["listInvitations"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/invitations/{id}": {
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
    /** Joins the organisation, or says no */
    post: operations["answerInvitation"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/computers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Lists where this person is signed in, this computer first */
    get: operations["listComputers"];
    put?: never;
    post?: never;
    /** Signs out on all other computers */
    delete: operations["signOutElsewhere"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/computers/{id}": {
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
    post?: never;
    /** Signs out on one computer, also on this one */
    delete: operations["signOut"];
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
    /**
     * @description Set when a person wants only a part of the way. The idea is done after this gate, and can go on later
     * @enum {string}
     */
    IdeaUntil: "what" | "look" | "plan_price";
    /** @enum {string} */
    Effort: "low" | "medium" | "high";
    /** @enum {string} */
    FlagKind: "paused" | "late" | "stuck" | "out_of_date";
    /**
     * @description What happens to a part of a prototype on its way to a product.
     *     keep: its code is taken as it is.
     *     change: its code is taken and changed.
     *     again: it is built again, and the prototype only shows what is meant.
     * @enum {string}
     */
    PrototypePart: "keep" | "change" | "again";
    /** @description The prototype that an idea makes a product of */
    Promotes: {
      ideaId?: string;
      ticketIds: string[];
      /** @description The strategy that it goes on with */
      strategy: string;
      /** @description What was built. It stays on its own branch */
      code: components["schemas"]["RepositoryCommit"][];
    };
    /**
     * @description idea: starts with a brief. Something is new or not clear yet.
     *     clear_change: starts with a note that has numbered points.
     * @enum {string}
     */
    IdeaPath: "idea" | "clear_change";
    /**
     * @description quick_fix: a small fix in one known place, with a note.
     *     exact: the same change in many places, made by code.
     *     batch: the same change in many places, and each one needs a look.
     * @enum {string}
     */
    TicketPath: "quick_fix" | "exact" | "batch";
    NoteText: {
      /** @description What is wrong or wanted */
      text: string;
      where: string;
      howToCheck: string;
      /** @description For a clear change. Left out, the text itself is the only point */
      points?: string[];
    };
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
      /** @description The person decided about their own work, because nobody else could. The note says why. People see “Own work, nobody else could decide” */
      ownWork?: boolean;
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
      /** @description The working week. Monday to Friday if left out */
      workDays?: components["schemas"]["WorkDay"][];
      currency: components["schemas"]["Currency"];
      /** @enum {string} */
      storage: "local" | "team_server";
      /** @description How long a computer stays signed in after its last use: 7, 30 or 90 days. 30 if left out */
      signedInDays?: number;
      logTime: components["schemas"]["LogTime"];
      /** @description Documents of all apps are kept there. If left out, each app keeps its own in one of its repositories */
      docsRepository?: components["schemas"]["DocsRepository"];
      /** @description Somebody is asked to become the Owner */
      offer?: components["schemas"]["Offer"];
      limits?: components["schemas"]["Limits"];
      agentsPaused?: components["schemas"]["AllPaused"];
      providers?: components["schemas"]["ProviderRules"];
      /** @description Own strategies, and built-in ones that were changed */
      strategies?: components["schemas"]["KeptStrategy"][];
      /** @description The key of the one that new apps start in */
      defaultStrategy?: string;
      /** @description Only what differs from the defaults */
      access?: components["schemas"]["AccessTable"];
    };
    Person: components["schemas"]["Stored"] & {
      name: string;
      email: string;
      roles: components["schemas"]["Role"][];
      models?: components["schemas"]["ModelChoices"];
      /** @description The ready coding tools of their computer, as of their last job. Estimates use the prices of the models that would be chosen */
      tools?: components["schemas"]["ToolHere"][];
      /** @description What was last found out about each coding tool */
      connections?: components["schemas"]["ToolConnection"][];
      signInReminders?: components["schemas"]["SignInReminder"][];
      /**
       * Format: date-time
       * @description When they asked to see the costs
       */
      costsAskedAt?: string;
      /** @description The repositories that they cannot open on their computer. They start and accept no work in them */
      unreachable?: string[];
      /** @enum {string} */
      status: "active" | "invited" | "deactivated";
      appIds: string[];
      /** Format: date-time */
      joinedAt?: string;
      notifications?: components["schemas"]["NotificationSettings"];
      invitation?: components["schemas"]["InvitedBy"];
      standIn?: components["schemas"]["StandIn"];
      /** @description Who took over what they held when they left */
      tookOver?: components["schemas"]["TookOver"];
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
      /** @description Built-in skills that no agent of the app gets */
      skillsOff?: string[];
      models?: components["schemas"]["ModelChoices"];
      /** @description Key of the strategy */
      strategy: string;
      base?: components["schemas"]["AppBase"];
      /** @description The tickets that a person put in an order for the merge. The others come after them, the first that waited first */
      mergeOrder?: string[];
      /** @description What a person did so that people can use the app */
      goLive?: components["schemas"]["GoLiveMark"][];
      /** @description No agent begins until a person has seen which tool and model will work and what it may cost */
      askBeforeWork?: boolean;
      peopleIds: string[];
      archived: boolean;
      /** @description Rules that differ for this app, by the kind of decision */
      decisionRules?: {
        [key: string]: components["schemas"]["RoleRule"];
      };
      limits?: components["schemas"]["Limits"];
      toolRules?: components["schemas"]["ToolRules"];
      /** @description The screens of the app and how they are reached. Left out until the first screen map */
      menu?: components["schemas"]["MenuScreen"][];
      /** @description Highest number of a screen ever given */
      lastScreen?: number;
      map?: components["schemas"]["AppMap"];
    };
    /** @description Who takes a kind of decision */
    RoleRule: {
      roles: components["schemas"]["Role"][];
      rule: components["schemas"]["DecisionRule"];
    };
    DecisionRuleChange: {
      /** @description The revision of the app the person started from */
      revision: number;
      roles: components["schemas"]["Role"][];
      rule: components["schemas"]["DecisionRule"];
    };
    ModelChoice: {
      provider: string;
      model: string;
    };
    /** @description What the organisation sets for the coding tools of everybody */
    ProviderRules: {
      /**
       * @description next: work goes to the same size or a higher one in the next tool.
       *     ask: the work waits, and its owner gets a card.
       *     It never goes to a smaller model without a yes.
       * @enum {string}
       */
      whenUsedUp: "next" | "ask";
      /**
       * Format: double
       * @description The share of a period of a plan that warns
       */
      warnAt: number;
      /** @description Which tool comes next, by key. Tools that are not named come after them, in the order of the person */
      order: string[];
      /** @description Tools that get no work */
      providersOff: string[];
      /** @description Models that are never chosen */
      modelsOff: components["schemas"]["ModelChoice"][];
      profiles?: components["schemas"]["ProviderProfile"][];
      caps?: components["schemas"]["ProfileCaps"];
    };
    /** @description A coding tool once more, with an account or an endpoint of its own. It is not in the order for a plan that is used up */
    ProviderProfile: {
      key: string;
      name: string;
      /** @description The coding tool that it is a profile of */
      base: string;
      /** @description Left out, the endpoint of the tool. Never with a name, a password or a key in it */
      endpoint?: string;
    };
    /** @description What profiles may cost in a month. Plans have limits of their own */
    ProfileCaps: {
      /** Format: double */
      personUSD: number;
      /** Format: double */
      organisationUSD: number;
    };
    /**
     * @description expired: it was connected, and the tool wants a new sign-in.
     *     not_connected: never signed in, or not looked at yet.
     *     not_ready: signed in, but the check of the tool did not pass.
     * @enum {string}
     */
    ToolConnectionState:
      | "connected"
      | "expired"
      | "not_connected"
      | "not_installed"
      | "not_ready";
    /** @description Whether a person is connected to a coding tool. Never which account */
    ToolConnection: {
      tool: string;
      state: components["schemas"]["ToolConnectionState"];
      /** Format: date-time */
      since?: string;
    };
    SignInReminder: {
      tool: string;
      /** @description Who asks */
      byId: string;
      /** Format: date-time */
      at: string;
    };
    AgentMove: {
      agent: components["schemas"]["AgentKey"];
      /** @description Left out when its work would wait */
      goesTo?: components["schemas"]["ModelChoice"];
    };
    ProviderModelRow: {
      model: string;
      off: boolean;
      /** @description The sizes of work that it does on the computer of who asks */
      sizes: components["schemas"]["ModelSize"][];
      /** @description The agents that use it, and where they go when it is off */
      moves: components["schemas"]["AgentMove"][];
    };
    ProviderRow: {
      key: string;
      off: boolean;
      /** @description How many people are connected */
      connected: number;
      models: components["schemas"]["ProviderModelRow"][];
      /** @description The agents that use it, and where they go when it is off */
      moves: components["schemas"]["AgentMove"][];
    };
    ProviderPerson: {
      id: string;
      name: string;
      roles: components["schemas"]["Role"][];
      tools: components["schemas"]["ToolConnection"][];
      /** @description The tools that they were asked to sign in to */
      reminded: string[];
    };
    ProviderList: {
      /** @description In the order for a plan that is used up */
      providers: components["schemas"]["ProviderRow"][];
      people: components["schemas"]["ProviderPerson"][];
      rules: components["schemas"]["ProviderRules"];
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
      /** @description Tests that failed on main before agents worked on it */
      failingTests?: string[];
    };
    Agreement: components["schemas"]["Stored"] & {
      fromRepositoryId: string;
      toRepositoryId: string;
      kind: components["schemas"]["AgreementKind"];
      file: string;
      /** @description The messages, services or tables it is about */
      names?: string[];
      version: number;
      tests: string[];
      /** @description It is not in the code any more. Old tickets still name it */
      removed?: boolean;
    };
    /** @description How one repository of an app runs. {port} in start, address, ready when and tests stands for the port that this run was given. It is also in PORT */
    RunPart: {
      repositoryId: string;
      kind: components["schemas"]["RunKind"];
      install?: string;
      start?: string;
      /** @description Where it answers, such as http://localhost:{port} */
      address?: string;
      /** @description A path that has to answer, such as /health, or a text that it writes. Left out, its port has to answer */
      readyWhen?: string;
      tests?: string;
      /** @description Names of the settings it needs, never their values */
      settings: string[];
      /** @description Other parts that it calls */
      needs?: components["schemas"]["RunNeed"][];
      database?: components["schemas"]["RunDatabase"];
      testEnvironment?: components["schemas"]["TestEnvironment"];
    };
    RunNeed: {
      repositoryId: string;
      /** @description The setting that gets the address of that part */
      setting: string;
    };
    /** @description A database that is made for one run and thrown away with it. Its address takes the place of whatever the setting holds */
    RunDatabase: {
      /** @enum {string} */
      kind: "postgres" | "sqlite";
      /** @description The setting that gets its address, for sqlite its file */
      setting: string;
      /** @description Parts with the same name share it. Left out, it is app */
      name?: string;
      /** @description The command that brings it up to date */
      migrate?: string;
    };
    RunRecipe: {
      /** @description In the order they start */
      parts: components["schemas"]["RunPart"][];
    };
    /** @description What a new product stands on. Left out for code that was there */
    AppBase: {
      technology: string;
      /** @description Code copied it. Otherwise agents build it as the first ticket */
      starter: boolean;
      /** @description The ticket that builds it. No other ticket is worked on before it is in main */
      ticketId?: string;
    };
    /** @description How a new product could be built. Nothing exists before a yes */
    ProductSuggestion: {
      name: string;
      understood: string;
      technology: string;
      /** @description One plain sentence */
      why: string;
      /** @description The person named the technology themselves */
      named: boolean;
      /** @description The tested starter for web apps fits */
      starter: boolean;
      kind: components["schemas"]["RunKind"];
      /** @description What this computer lacks to build or run it */
      missing: components["schemas"]["MissingTool"][];
      /** @description What has to be installed, in the words of the runner. It looks again after the yes */
      needs: string[];
      /** @description Why this computer cannot build or run it, in plain words */
      cannot?: string;
    };
    /** @description Counts of what was found. One is left out until it is known */
    ReadSoFar: {
      repositories?: number;
      files?: number;
      parts?: number;
      agreements?: number;
      screens?: number;
      areas?: number;
    };
    MapPart: {
      name: string;
      /** @description One plain sentence */
      about: string;
      /** @description The folder of the code that it is in */
      place?: string;
    };
    /** @description What an app consists of, as an agent read it from the code */
    CodeMap: {
      /** @description The programs and services */
      parts: components["schemas"]["MapPart"][];
      /** @description What the software is about, in words of the people who use it */
      areas: components["schemas"]["MapPart"][];
      screens: components["schemas"]["MenuScreen"][];
      found: components["schemas"]["ReadSoFar"];
    };
    /** @description The map that a person said yes to */
    AppMap: {
      parts: components["schemas"]["MapPart"][];
      areas: components["schemas"]["MapPart"][];
      answers: components["schemas"]["AnsweredQuestion"][];
      personId: string;
      /** Format: date-time */
      at: string;
    };
    CodeReading: {
      /** @description Nobody has said yes yet to the first work in this app */
      needed: boolean;
      /** @description Why nothing could read it now */
      waits?: string;
      /** @description What would read it */
      work?: components["schemas"]["WorkOfSize"];
      /** @description What it will probably cost. Left out for people who may not see costs */
      readPrice?: components["schemas"]["PriceRange"];
      /** @description The own reading that goes on, or whose map waits for a yes */
      chatId?: string;
      map?: components["schemas"]["AppMap"];
    };
    ReadCode: {
      commandId: components["schemas"]["CommandId"];
    };
    KeepCodeMap: {
      /** @description The message with the map that the person saw */
      messageId: string;
      answers: components["schemas"]["AnsweredQuestion"][];
    };
    BeginProduct: {
      /** @description The message with the suggestion that the person saw */
      messageId: string;
      name: string;
      key: components["schemas"]["AppKey"];
      strategy: string;
      /** @description A new or empty folder on this computer */
      place: string;
      models: components["schemas"]["ModelChoices"];
      /** @description The other tool that the person saw reading the hardest work */
      reader?: components["schemas"]["ModelChoice"];
    };
    Chat: components["schemas"]["Stored"] & {
      personId: string;
      appId?: string;
      title: string;
      /** @description It holds the questions of the person about this ticket. Whoever sees the ticket reads them there. It is in no list of chats */
      ticketId?: string;
      /** @description The same for an idea */
      ideaId?: string;
      /** @description It is with the Designer about the screens of the idea. Whoever sees designs and the idea reads it. Left out otherwise */
      designs?: boolean;
      /** @description It is about a product that does not exist yet. The Planner answers with a suggestion how to build it. It is in no list of chats */
      newProduct?: boolean;
      /** @description An agent reads the code of the app for its first map. It is in no list of chats */
      readsCode?: boolean;
      /** @description It is about the instructions of an agent. It is in no list of chats */
      aboutAgent?: boolean;
      /** @description A model words the note of this release. It is in no list of chats */
      releaseId?: string;
      /** @description It is in no app, so nobody else reads it */
      private: boolean;
      /** @description It was moved to its app, and everybody who works there can read it. A chat that began in an app stays with the person */
      shared?: boolean;
      /** @description The start of the last message */
      last: string;
      /** Format: date-time */
      lastAt: string;
      /** @description Taken off the list */
      hidden?: boolean;
      removed?: boolean;
    };
    Message: components["schemas"]["Stored"] & {
      chatId: string;
      /** @description Left out when an agent wrote the message */
      personId?: string;
      text: string;
      /** @description It is for the owner of the idea, and no agent answers */
      toOwner?: boolean;
      way?: components["schemas"]["MessageWay"];
      /** @description Names of what was attached to it */
      files?: string[];
      /** Format: date-time */
      editedAt?: string;
      /** @description How far the answer is. Left out when an agent wrote the message, and for a message from before there were answers */
      step?: components["schemas"]["MessageStep"];
      noAnswerBecause?: string;
      /** @description It was understood as a question. An agent answers it next */
      asks?: boolean;
      /** @description The message that this one answers */
      answersId?: string;
      /** @description It answers a question. Say that nothing was changed */
      nothingChanged?: boolean;
      /** @description It wants to change or to try the instructions of an agent */
      aboutInstructions?: components["schemas"]["AboutInstructions"];
      /** @description It asks for the page that is missing in Knowledge */
      gapId?: string;
      /** @description The text in which an agent suggests the changes that were asked for */
      document?: components["schemas"]["DocumentRef"];
      /** @description How many changes were suggested in that text */
      suggested?: number;
      /** @description What on a screen the message is about */
      pointsAt?: components["schemas"]["ScreenPart"][];
      /** @description The app asked for it in the name of the person, such as for the other states after a yes */
      byApp?: boolean;
      /** @description What the Designer drew for the message that this one answers */
      drawingId?: string;
      /** @description What was understood. Nothing exists before a yes */
      wishes?: components["schemas"]["Wish"][];
      suggestion?: components["schemas"]["ProductSuggestion"];
      /** @description What the agent that reads the code for it has found */
      readSoFar?: components["schemas"]["ReadSoFar"];
      map?: components["schemas"]["CodeMap"];
      /** @description What the agent asks about the map */
      questions?: components["schemas"]["AgentQuestion"][];
    };
    /**
     * @description waiting: no agent has it yet.
     *     reading: an agent finds out what kind of work it is.
     *     answering: an agent answers a question.
     *     drawing: the Designer draws or changes screens.
     *     choosing: the Planner suggests how to build a new product.
     *     mapping: an agent reads the code of an app for its first map.
     *     wording: a small model words a release note.
     * @enum {string}
     */
    MessageStep:
      | "waiting"
      | "reading"
      | "answering"
      | "drawing"
      | "choosing"
      | "mapping"
      | "wording"
      | "done"
      | "stopped"
      | "failed";
    /**
     * @description exact: the same change in many places, made by code.
     *     batch: the same change in many places, and each one needs a look.
     * @enum {string}
     */
    WishKind:
      | "question"
      | "quick_fix"
      | "exact"
      | "batch"
      | "clear_change"
      | "idea";
    /**
     * @description sent: somebody else decides whether it starts.
     *     answered: a question. Nothing was changed.
     * @enum {string}
     */
    WishState: "open" | "started" | "sent" | "thrown" | "answered";
    WishPlace: {
      id: string;
      name: string;
    };
    Wish: {
      kind: components["schemas"]["WishKind"];
      understood: string;
      risks: components["schemas"]["RiskKind"][];
      /** @description Asked when the agent was not sure. Without an answer it takes the longer way */
      question?: string;
      /** @description It goes before all other work. No check is left out */
      urgent?: boolean;
      /** @description Left out for people who may not see costs */
      range?: components["schemas"]["PriceRange"];
      priceNotKnown?: boolean;
      /** @description How many more times a person decides after this yes */
      yeses?: number;
      /** @description The repositories to choose from, when the app has several and the work changes one */
      places?: components["schemas"]["WishPlace"][];
      /** @description The one that was named, or the first */
      placeId?: string;
      /** @description Keys of the own agents that fit this work */
      agents?: string[];
      state: components["schemas"]["WishState"];
      itemKind?: components["schemas"]["ItemKind"];
      itemId?: string;
      itemNumber?: string;
    };
    MoveChat: {
      commandId: components["schemas"]["CommandId"];
      appId: string;
    };
    WishAnswer: {
      commandId: components["schemas"]["CommandId"];
      /** @description Its place in the list */
      wish: number;
      /**
       * @description read_as: it was understood wrongly. It is shown again as the other
       *     kind, and still needs a yes.
       * @enum {string}
       */
      answer: "yes" | "no" | "read_as";
      /** @description The other reading. With yes it starts as this kind. Needed for read_as */
      kind?: components["schemas"]["WishKind"];
      until?: components["schemas"]["IdeaUntil"];
      placeId?: string;
    };
    MessageWaits: {
      waiting: boolean;
    };
    TakeMessage: {
      versions: components["schemas"]["RuleVersions"];
      /** @description In the order of the person */
      tools: components["schemas"]["ToolHere"][];
    };
    EarlierMessage: {
      fromPerson: boolean;
      text: string;
    };
    MessageWork: {
      messageId: string;
      token: string;
      step: components["schemas"]["MessageStep"];
      tool: string;
      model: string;
      size: components["schemas"]["ModelSize"];
      effort: components["schemas"]["Effort"];
      coveredByPlan: boolean;
      /** @description For the coding tool only. It is never shown, logged or kept */
      instructions: string;
      text: string;
      /** @description Names of what is attached */
      files: string[];
      /** @description The last messages before it, the oldest first */
      earlier: components["schemas"]["EarlierMessage"][];
      /** @description Only to read, and only for a question in an app */
      repositories: components["schemas"]["Repository"][];
      /** @description Own agents to choose from. Left out when there are none */
      agents?: components["schemas"]["AgentToChoose"][];
      /** @description Instructions of an agent that the message is about. The answer is a text */
      aboutInstructions?: string;
      /** @description With its parts. The answer is what should change in it, not a text */
      document?: components["schemas"]["Document"];
      /** @description Screens to draw or change. The answer is the files */
      drawing?: components["schemas"]["DrawingWork"];
      /** @description The map that the message wants to change */
      map?: components["schemas"]["CodeMap"];
      /** @description The tickets of a release whose note is worded */
      note?: components["schemas"]["NoteTicket"][];
    };
    SortedWish: {
      kind: components["schemas"]["WishKind"];
      understood: string;
      risks: components["schemas"]["RiskKind"][];
      sure: boolean;
      question?: string;
      urgent?: boolean;
      /** @description Keys of the own agents that fit this work */
      agents?: string[];
    };
    MessageAnswer: {
      /** @description After reading */
      wishes?: components["schemas"]["SortedWish"][];
      /** @description After answering */
      text?: string;
      /** @description Only for a message about a document */
      changes?: components["schemas"]["ProposedChange"][];
      /** @description Only for a message to the Designer. The files that are new or changed */
      drawn?: components["schemas"]["DrawnFile"][];
      /** @description Only for a message about a new product */
      suggestion?: components["schemas"]["ProductSuggestion"];
      /** @description Only after reading the code of an app */
      map?: components["schemas"]["CodeMap"];
      /** @description Only with a first map */
      questions?: components["schemas"]["AgentQuestion"][];
      /** @description Only for a release note */
      note?: components["schemas"]["WordedLine"][];
      /** @description Why there is no answer, in plain words */
      failed?: string;
      usage: components["schemas"]["Usage"][];
    };
    /** @description What an agent wants to change in a text. A person decides on each */
    ProposedChange: {
      kind: components["schemas"]["SuggestionKind"];
      partId?: string;
      text?: string;
      why: string;
    };
    /** @enum {string} */
    HowBad: "stops_people" | "has_a_way_around" | "small";
    TicketOriginQuestion: {
      appId: string;
      text: string;
    };
    TicketOrigin: {
      ticketId?: string;
      number?: string;
      title?: string;
      /** @description The files and checks that the text and the ticket share */
      names: string[];
    };
    /** @description How the agent works on a message. What is left out is set by the app */
    MessageWay: {
      mode?: components["schemas"]["AgentMode"];
      tool?: string;
      /** @description As the tool names it. Always together with the tool */
      model?: string;
      effort?: components["schemas"]["Effort"];
    };
    MessageText: string;
    NewMessage: {
      commandId: components["schemas"]["CommandId"];
      /** @description Left out when the message is only files */
      text?: components["schemas"]["MessageText"];
      way?: components["schemas"]["MessageWay"];
      /** @description Files and links that the person kept for this message */
      attachmentIds?: string[];
    };
    NewChat: {
      /** @description Sent again with the same commandId, no second chat is made */
      commandId: components["schemas"]["CommandId"];
      /** @description Left out for a private chat */
      appId?: string;
      /** @description It is about something that does not exist yet */
      newProduct?: boolean;
      /** @description Left out when the message is only files */
      text?: components["schemas"]["MessageText"];
      way?: components["schemas"]["MessageWay"];
      attachmentIds?: string[];
    };
    ChatChange: {
      revision: number;
      title?: string;
      hidden?: boolean;
    };
    MessageChange: {
      revision: number;
      text: components["schemas"]["MessageText"];
    };
    IdeaProgress: {
      ideaId: string;
      /** @description How many of its gates have their yes */
      yeses: number;
      /** @description How many gates wait for a person on its way. 0 before it starts */
      gates: number;
      /** @description How many agents work on it now */
      working: number;
      /** @description Why it was declined or cancelled */
      why?: string;
    };
    IdeasInApp: {
      appId: string;
      ideas: number;
    };
    IdeasProgress: {
      ideas: components["schemas"]["IdeaProgress"][];
      /** @description How many ideas of each app are being prepared that the person does not see yet */
      preparing: components["schemas"]["IdeasInApp"][];
    };
    TicketProgress: {
      ticketId: string;
      parts: components["schemas"]["PartOfTicket"][];
      /** @description Left out before the ticket has checks */
      checks?: components["schemas"]["CheckCount"];
      /** @description How many agents work on it now */
      working: number;
    };
    CheckCount: {
      passed: number;
      failed: number;
      total: number;
    };
    PartOfTicket: {
      part: components["schemas"]["PartName"];
      /** @description Of the tasks of this part, the one that matters most */
      state: components["schemas"]["TaskState"];
      done: number;
      tasks: number;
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
      until?: components["schemas"]["IdeaUntil"];
      /** @description Left out for people who may not see costs */
      range?: components["schemas"]["PriceRange"];
      /**
       * Format: double
       * @description The money that a person accepted for the whole idea. Left out for people who may not see costs
       */
      limit?: number;
      /** @description Left out means idea */
      path?: components["schemas"]["IdeaPath"];
      /** @description A screen is new or redrawn. Without it there is no screen map, no screens and no gate Look. Left out until it is known */
      screensChange?: boolean;
      /** @description Written by a person and handed in. The agent of the stage checks them and does not write them again */
      ownDocuments?: components["schemas"]["OwnDocument"][];
      promotes?: components["schemas"]["Promotes"];
      /** @description People who want this too */
      wantedByIds: string[];
      /** @description Its draft was deleted. No answer holds it */
      removed?: boolean;
      /** @description Its work goes before all other work */
      urgent?: boolean;
      /**
       * Format: double
       * @description Left out for people who may not see costs
       */
      cost?: number;
      /** @description Some of the work has no known price, so the amount is too low or left out */
      priceNotKnown?: boolean;
      /** @description Keys of the own agents that were chosen for it. Each does the work of the one it is a copy of */
      agents?: string[];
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
      draft?: components["schemas"]["StageDraft"];
    };
    AffectedTicket: {
      id: string;
      number: string;
      title: string;
      /** @description What is different for it, in words */
      changes: string[];
    };
    /** @description A document while an agent writes it. It stays when the work is stopped, and goes when the document is handed in */
    StageDraft: {
      /** @description The sections that are finished */
      text: string;
      /** @description The heading of the section that is being written */
      section?: string;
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
      /** @description The text of the file. Left out in lists */
      content?: string;
      /** @description The text in parts that keep their ids while it changes. Left out in lists */
      parts?: components["schemas"]["DocumentPart"][];
      /** @description The documents that changed since this one was written from them. Worked out when it is read. Left out when there is none */
      outdatedBy?: components["schemas"]["DocumentRef"][];
      /** @description Tickets that agents work on with an older version, and that a yes to this one marks as out of date. Worked out when it is read. Left out when there is none */
      affects?: components["schemas"]["AffectedTicket"][];
      /** @description The numbered points of requirements or a note */
      points?: components["schemas"]["Point"][];
      /** @description Highest point number ever given */
      lastPoint?: number;
      /** @description The rows of a screen map */
      screens?: components["schemas"]["MapRow"][];
      /** @description The screens that the app had when a screen map was made. Left out when they were not known */
      menu?: components["schemas"]["MenuScreen"][];
      /** @description Other ideas that change a screen of this map too. Worked out when it is read. Left out when there is none */
      sameScreens?: components["schemas"]["SameScreen"][];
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
    /** @description A screen of the screen map that is new or changes */
    MapRow: {
      /** @description Stays with its screen in every version of the map */
      id: string;
      name: string;
      /** @enum {string} */
      change: "new" | "changed";
      /** @description In one plain line */
      why: string;
      /** @description The screen of today that it changes, by its id in the menu. Left out for a new one, and for one that the menu does not have */
      of?: string;
      /** @description The screen that it stands under, by its id in the menu or in this map. Left out at the top, or when a changed screen stays where it is */
      under?: string;
    };
    /** @description A screen that an app has today */
    MenuScreen: {
      /** @description Never changes and is never used again */
      id: string;
      name: string;
      /** @description The screen that it stands under */
      under?: string;
      from?: components["schemas"]["MenuOrigin"];
    };
    /** @description The row of a screen map that added a screen */
    MenuOrigin: {
      ideaId: string;
      row: string;
    };
    /** @description Another idea that changes a screen of this map too */
    SameScreen: {
      /** @description Its id in the menu */
      screenId: string;
      ideaId: string;
      number: string;
      title: string;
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
      appId: string;
      repositoryId: string;
      /** @description Where its files stand below docs/design, such as refunds/refund-form */
      folder: string;
      flow: string;
      name: string;
      version: number;
      state: components["schemas"]["ScreenState"];
      /** @description Of all its files. Left out without a file */
      fingerprint?: string;
      /** @description Who last changed it by hand. Left out when no person did */
      authorId?: string;
      files: components["schemas"]["ScreenFiles"];
      signature?: components["schemas"]["Signature"];
      /** @description States that were drawn after the yes. The yes and the fingerprint do not cover them */
      later?: components["schemas"]["ScreenFileState"][];
      asked?: components["schemas"]["ScreenAsked"];
    };
    /** @description One file for each state of the screen */
    ScreenFiles: {
      main?: components["schemas"]["ScreenFile"];
      empty?: components["schemas"]["ScreenFile"];
      loading?: components["schemas"]["ScreenFile"];
      error?: components["schemas"]["ScreenFile"];
    };
    ScreenFile: {
      /** @description Its path below docs/design */
      file: string;
      fingerprint: string;
      /** @description Where the file is shown to this person, without scripts and without the network. Works for a day. Left out in events */
      address?: string;
      /** @description Why it cannot be shown, in plain words. Left out when it can */
      broken?: string;
    };
    /** @description A change that somebody asked for and that is not drawn yet */
    ScreenAsked: {
      personId: string;
      /** Format: date-time */
      at: string;
      note: string;
    };
    /** @enum {string} */
    ScreenFileState: "main" | "empty" | "loading" | "error";
    /** @description A text on a drawn screen */
    ScreenPart: {
      screenId: string;
      fileState: components["schemas"]["ScreenFileState"];
      /** @description Its words. Left out for the whole screen */
      text?: string;
    };
    /** @description One state of a screen, as HTML */
    DrawnFile: {
      /** @description The name of the screen, as in the screen map */
      name: string;
      fileState: components["schemas"]["ScreenFileState"];
      text: string;
      /** @description The fingerprint of the file that the work began with. Sent back as it was. Left out for a new file */
      before?: string;
    };
    DrawingWork: {
      /** @description What the idea is for, with its points */
      about: string;
      /** @description The screens that may be drawn */
      rows: components["schemas"]["MapRow"][];
      /** @description What is drawn already */
      files: components["schemas"]["DrawnFile"][];
    };
    Drawing: components["schemas"]["Stored"] & {
      appId: string;
      ideaId?: string;
      /** @description Who changed it by hand. Left out for the Designer */
      personId?: string;
      /** @description The message to the Designer that asked for it */
      messageId?: string;
      /** @description The job that drew it */
      jobId?: string;
      files: components["schemas"]["DrawingFile"][];
      /** @description The drawing that this one takes back */
      undoes?: string;
      undoneById?: string;
    };
    DrawingFile: {
      repositoryId: string;
      screenId: string;
      name: string;
      fileState: components["schemas"]["ScreenFileState"];
      /** @description Its path below docs/design */
      file: string;
      /** @description The fingerprint of the file before. Left out for a new one */
      before?: string;
      /** @description The fingerprint of the file after. Left out when it goes */
      after?: string;
      state: components["schemas"]["DrawingState"];
    };
    /**
     * @description waiting: it does not stand in the repository yet.
     *     written: the file in the repository is like this, or was.
     *     dropped: somebody changed the file in the repository first. That holds.
     * @enum {string}
     */
    DrawingState: "waiting" | "written" | "dropped";
    /** @description What has to stand in a file of docs/design. It is only written when the file still is as it was before */
    DesignWrite: {
      repositoryId: string;
      file: string;
      before?: string;
      /** @description Left out when the file has to go */
      text?: string;
    };
    DesignChat: {
      /** @description What everybody wrote to the Designer about this idea, the oldest first */
      messages: components["schemas"]["Message"][];
      /** @description All changes of its screens, the oldest first */
      drawings: components["schemas"]["Drawing"][];
    };
    AskDesignerCommand: {
      commandId: components["schemas"]["CommandId"];
      ideaId: string;
      text: string;
      pointsAt?: components["schemas"]["ScreenPart"][];
    };
    ChangeScreenTextCommand: {
      commandId: components["schemas"]["CommandId"];
      screenId: string;
      fileState: components["schemas"]["ScreenFileState"];
      /** @description Of the file that was looked at */
      fingerprint: string;
      before: string;
      /** @description Which one it is, when these words stand there more than once */
      nth: number;
      after: string;
    };
    UndoDrawingCommand: {
      commandId: components["schemas"]["CommandId"];
      drawingId: string;
    };
    ScreenComment: components["schemas"]["Stored"] & {
      screenId: string;
      fileState: components["schemas"]["ScreenFileState"];
      /** @description From the left, on a screen that is 1280 wide */
      x: number;
      /** @description From the top */
      y: number;
      /** @description The version it was written on */
      version: number;
      personId: string;
      text: string;
      replies: components["schemas"]["DocumentReply"][];
      /** @description Who does it */
      forId?: string;
      /** @description Who gave it to them */
      handedById?: string;
      /** @description The Designer gets it with the next round. Left out otherwise */
      forAgent?: boolean;
      resolvedById?: string;
      /** Format: date-time */
      resolvedAt?: string;
      /**
       * Format: date-time
       * @description Its text is gone, and it is no longer listed
       */
      deletedAt?: string;
    };
    ScreenDetail: {
      screen: components["schemas"]["Screen"];
      /** @description All versions, the newest first */
      versions: components["schemas"]["Screen"][];
      comments: components["schemas"]["ScreenComment"][];
      /** @description The idea that adds or changes it now. Left out when there is none, or the reader may not see it */
      ideaId?: string;
      /** @description The open card about the screens of this idea */
      look?: components["schemas"]["Decision"];
      /** @description The screens that are signed with one yes, this one too */
      together: string[];
      /** @description A change can be asked for without a card */
      mayAskChange: boolean;
      /** @description The texts that are new since the last change that was made here. Left out when nothing was, or the file is new */
      changed?: components["schemas"]["ChangedText"][];
    };
    ChangedText: {
      fileState: components["schemas"]["ScreenFileState"];
      /** @description With one space between words */
      text: string;
      /** @description Which one of those in the file that say the same */
      nth: number;
    };
    CommentOnScreenCommand: {
      commandId: components["schemas"]["CommandId"];
      screenId: string;
      fileState: components["schemas"]["ScreenFileState"];
      x: number;
      y: number;
      text: string;
    };
    /** @description One of the fields below commentId, not several */
    ChangeScreenCommentCommand: {
      commandId: components["schemas"]["CommandId"];
      commentId: string;
      answer?: string;
      text?: string;
      /** @description Who does it. Empty gives it back to nobody */
      forId?: string;
      /** @description Gives it to the Designer, or takes it back */
      forAgent?: boolean;
      resolved?: boolean;
      delete?: boolean;
    };
    RequestScreenChangeCommand: {
      commandId: components["schemas"]["CommandId"];
      screenId: string;
      /** @description The version that was looked at */
      version: number;
      note: string;
    };
    DesignFile: {
      /** @description Its path below docs/design */
      file: string;
      fingerprint: string;
      /** @description The person of this computer changed it last, as Git and the folder say. Left out when somebody else did, or nobody knows */
      mine?: boolean;
    };
    /** @description All files that stand in docs/design of a repository */
    DesignFolder: {
      files: components["schemas"]["DesignFile"][];
    };
    DesignText: {
      text: string;
    };
    /** @description The files whose text the server does not have. Nothing changed until it has them all */
    DesignsWanted: {
      fingerprints: string[];
    };
    /** @description A screen that an item needs */
    DesignedScreen: {
      /** @description Its id in the screen map */
      rowId: string;
      name: string;
      state: components["schemas"]["ScreenState"];
      /** @description The drawn screen. Left out without a file */
      screenId?: string;
    };
    /** @description A ticket that needs screens, or an idea that has no tickets yet */
    DesignedItem: {
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      number: string;
      title: string;
      appId: string;
      ownerId: string;
      /** @description The idea of a ticket */
      ideaId?: string;
      /** @description An agent draws now */
      drawing: boolean;
      screens: components["schemas"]["DesignedScreen"][];
    };
    Designs: {
      items: components["schemas"]["DesignedItem"][];
      screens: components["schemas"]["Screen"][];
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
      /** @description Left out for a ticket that was split from an idea */
      path?: components["schemas"]["TicketPath"];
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
      /** @description Only for a ticket that brings a part of a prototype into main */
      fromPrototype?: components["schemas"]["PrototypePart"];
      howBad?: components["schemas"]["HowBad"];
      /** @description It goes before all other work. No check is left out */
      urgent?: boolean;
      /** @description The ticket in main that this bug came from */
      cameFromId?: string;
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
      /** @description Some of the work has no known price, so the amount is too low or left out */
      priceNotKnown?: boolean;
      /** @description Keys of the own agents that were chosen for it. Each does the work of the one it is a copy of */
      agents?: string[];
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
      /** @description What it does, in a few plain words. Left out when the plan did not say it */
      title?: string;
      part: components["schemas"]["PartName"];
      repositoryId: string;
      /** @description Files the task may change */
      files: string[];
      dependsOnIds: string[];
      agreementIds: string[];
      state: components["schemas"]["TaskState"];
      flags: components["schemas"]["Flag"][];
      group?: components["schemas"]["TaskGroup"];
      /** @description Places that stay as they are, each with the reason */
      leftOut?: components["schemas"]["LeftOut"][];
    };
    Run: components["schemas"]["Stored"] & {
      jobId?: string;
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
      /** @description The point of the requirements that it comes from. Left out for the check of a note */
      point?: number;
      /** @description Somebody asked for it when they tried the result. Then the point is one of the note of the ticket, and each review says if it is done */
      wish?: boolean;
      byHand?: components["schemas"]["CheckedByHand"];
      /** @description The engine works it out from what is known of the code that the ticket has now */
      state: components["schemas"]["CheckState"];
    };
    CheckedByHand: {
      personId: string;
      /** Format: date-time */
      at: string;
      note: string;
      /** @description The code that the person tried. It counts for this code only */
      commits: components["schemas"]["RepositoryCommit"][];
    };
    TestPicture: {
      id: string;
      /** @description The path that the tests gave it */
      name: string;
    };
    TicketChecks: {
      checks: components["schemas"]["CheckWithProof"][];
      /** @description The code that the states are about. The commands name it */
      commits: components["schemas"]["RepositoryCommit"][];
      /** @description The tests run again now */
      running: boolean;
      mayRunAgain: boolean;
      /** @description Why the tests cannot run again now, in plain words */
      whyNotAgain?: string;
      mayCheckByHand: boolean;
      /** @description Why nobody can check by hand now, in plain words */
      whyNotByHand?: string;
      /** @description Who may check by hand, besides the owner of the ticket */
      byHandRoles: components["schemas"]["Role"][];
    };
    CheckWithProof: {
      check: components["schemas"]["Check"];
      /** @description The document that it comes from */
      from?: {
        type: components["schemas"]["DocumentType"];
        documentId: string;
        version: number;
        itemKind: components["schemas"]["ItemKind"];
        itemId: string;
      };
      /** @description The files with its tests */
      tests: string[];
      /** @description Why it has no test, in plain words */
      whyNoTest?: string;
      /** @description What is known about it for the code of the ticket now, the newest first */
      proof: components["schemas"]["CheckProof"][];
    };
    CheckProof: {
      /**
       * @description tests: the app ran the tests.
       *     agent: the Tester tried it in the running app, or a reviewer looked
       *     for what a person had asked for.
       *     person: somebody tried it by hand.
       * @enum {string}
       */
      from: "tests" | "agent" | "person";
      outcome: components["schemas"]["CheckOutcome"];
      /** Format: date-time */
      at: string;
      /** @description The run that it comes from */
      jobId?: string;
      personId?: string;
      /** @description What the person or the agent says, or why it was not run */
      note?: string;
      /** @description The end of what the tests wrote, or the place that failed */
      log?: string;
      pictures: components["schemas"]["TestPicture"][];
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
      /**
       * Format: date-time
       * @description When a person marked it as released
       */
      releasedAt?: string;
      /** @description What an agent or a person wrote. The note itself is read at /releases/{id}/note */
      noteLines?: components["schemas"]["NoteLine"][];
      /** @description The message with which the last wording was asked for */
      noteMessageId?: string;
      flags: components["schemas"]["Flag"][];
    };
    /**
     * @description care: somebody who uses it has to do something, or something stops working.
     * @enum {string}
     */
    NoteKind: "care" | "new" | "fixed";
    NoteLine: {
      ticketId: string;
      kind: components["schemas"]["NoteKind"];
      text: string;
      /**
       * @description Who wrote the words
       * @enum {string}
       */
      writtenBy: "app" | "agent" | "person";
    };
    NoteLineText: {
      ticketId: string;
      text: string;
    };
    ReleaseNote: {
      lines: components["schemas"]["NoteLine"][];
      /**
       * @description Left out when no agent words it
       * @enum {string}
       */
      wording?: "waiting" | "working" | "failed";
      failedBecause?: string;
    };
    /** @description What an agent knows of a ticket when it words its line */
    NoteTicket: {
      number: string;
      title: string;
      kind: components["schemas"]["NoteKind"];
      about: string;
    };
    WordedLine: {
      number: string;
      kind: components["schemas"]["NoteKind"];
      text: string;
    };
    WordNoteCommand: {
      commandId: components["schemas"]["CommandId"];
      releaseId: string;
    };
    /** @description One try of an agent, from its run */
    Try: {
      /** @description What the agent says it did */
      what: string;
      /** @description What came of it. Left out when nothing was checked */
      result?: string;
      /** @enum {string} */
      why: "failed" | "crashed" | "blocked";
    };
    Decision: components["schemas"]["Stored"] & {
      kind: components["schemas"]["DecisionKind"];
      appId?: string;
      itemKind: components["schemas"]["ObjectKind"];
      itemId: string;
      question: string;
      reason: string;
      facts: string[];
      /** @description What the agents tried before a person was asked, the oldest first. Only on a card about something stuck */
      tried?: components["schemas"]["Try"][];
      sentBackWhy?: components["schemas"]["SentBackWhy"];
      notReadyBecause?: string;
      /** @description The document versions the answer covers */
      versions: components["schemas"]["DocumentRef"][];
      /** @description The commits the answer covers */
      commits: components["schemas"]["RepositoryCommit"][];
      rule: components["schemas"]["DecisionRule"];
      mayDecide: components["schemas"]["Role"][];
      signatures: components["schemas"]["Signature"][];
      /** @description What an agent asks, when it is more than the question of the card. The answer has one line for each */
      questions?: components["schemas"]["AgentQuestion"][];
      /** @description What can be answered. Left out when it is a yes, or free text for questions */
      options?: components["schemas"]["DecisionOption"][];
      answer?: string;
      /**
       * Format: date-time
       * @description When the answer takes effect. Until then the person can take it back
       */
      effectiveAt?: string;
      /** Format: date-time */
      remindedAt?: string;
      /** @description The job that waits for the answer */
      jobId?: string;
      /** @description What happens after a yes */
      afterYes: string;
      /** @description What happens after a no */
      afterNo: string;
      /** @description The stages that the work can be sent back to. The last one is where it goes without a choice */
      backTo?: components["schemas"]["StageKey"][];
      /** @description Left out for people who may not see costs */
      money?: components["schemas"]["DecisionMoney"];
      /**
       * Format: double
       * @description The limit that a person set with the answer. Left out for people who may not see costs
       */
      limit?: number;
      /** @description Which tickets a person tries, set with the answer */
      tries?: components["schemas"]["TriesChoice"];
      passedOn?: components["schemas"]["PassedOn"][];
      reminders?: components["schemas"]["CardReminder"][];
      state: components["schemas"]["DecisionState"];
    };
    PageVersion: {
      number: number;
      /** Format: date-time */
      at: string;
      /** @description Left out when an agent wrote it */
      byId?: string;
      title: string;
      text: string;
      /** @description What changed and why */
      note?: string;
    };
    Page: components["schemas"]["Stored"] & {
      /** @description Left out for a page of all apps */
      appId?: string;
      folder: string;
      title: string;
      /** @description Markdown. Its headings are the sections */
      text: string;
      ownerId: string;
      version: number;
      /** @description All of them, the last is the one now */
      versions: components["schemas"]["PageVersion"][];
      state: components["schemas"]["PageState"];
      /**
       * @description After this day somebody should look at it again
       * @example 2026-03-09
       */
      reviewDate?: string;
      /** @description The gap that it fills */
      gapId?: string;
      /** @description A draft that was thrown away */
      removed?: boolean;
    };
    PageComment: components["schemas"]["Stored"] & {
      pageId: string;
      personId: string;
      text: string;
      removed?: boolean;
    };
    KnowledgeFolder: components["schemas"]["Stored"] & {
      /** @description Left out for a folder of all apps */
      appId?: string;
      parent: string;
      name: string;
    };
    KnowledgeGap: components["schemas"]["Stored"] & {
      appId: string;
      title: string;
      /** @description Where the page belongs */
      folder: string;
      searches: components["schemas"]["GapSearch"][];
      dismissed?: boolean;
      /** @description Who was asked to write it */
      assignedId?: string;
      assignedById?: string;
      /** Format: date-time */
      assignedAt?: string;
      /** @description The question to the agent that writes the page */
      messageId?: string;
      /** @description The page that was written for it */
      pageId?: string;
    };
    GapSearch: {
      jobId: string;
      /** Format: date-time */
      at: string;
      agent: components["schemas"]["AgentKey"];
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
    };
    /**
     * @description written: a person or an agent wrote it.
     *     map: the areas and parts of the app, that a person said yes to.
     *     screens: the screens of the app.
     *     agreement: how two parts of the app talk to each other, from the code.
     *     document: a document of an idea.
     * @enum {string}
     */
    PageKind: "written" | "map" | "screens" | "agreement" | "document";
    PageLine: {
      id: string;
      kind: components["schemas"]["PageKind"];
      title: string;
      folder: string;
      state: components["schemas"]["PageState"];
      ownerId?: string;
      /** Format: date-time */
      changedAt?: string;
      changedById?: string;
      /** @description Where the words of a search stand in its text */
      found?: string;
      /** @description Of a document */
      ideaId?: string;
    };
    KnowledgeFolderLine: {
      id: string;
      name: string;
      about?: string;
      parent?: string;
      /** @description Every app reads what is in it */
      shared?: boolean;
      /** @description Of a folder that somebody made. Others cannot be changed */
      revision?: number;
      /** @description New folders and pages can be put into it */
      holds: boolean;
    };
    KnowledgeGapLine: {
      id: string;
      revision: number;
      title: string;
      folder: string;
      /** @description Searches in the last 30 days */
      count: number;
      agents: components["schemas"]["AgentKey"][];
      /** Format: date-time */
      lastAt: string;
      assignedId?: string;
      /** @description An agent writes the page now */
      writing: boolean;
      /** @description Why the last try gave no page */
      failed?: string;
    };
    KnowledgeTree: {
      folders: components["schemas"]["KnowledgeFolderLine"][];
      pages: components["schemas"]["PageLine"][];
      gaps: components["schemas"]["KnowledgeGapLine"][];
    };
    /** @description A page of Knowledge that an agent was given */
    JobPage: {
      id: string;
      version: number;
    };
    PageUse: {
      /** Format: date-time */
      at: string;
      agent: components["schemas"]["AgentKey"];
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      number: string;
      title: string;
    };
    PageLink: {
      /** @enum {string} */
      kind: "page" | "idea" | "ticket";
      id: string;
      title: string;
    };
    PageView: {
      line: components["schemas"]["PageLine"];
      text: string;
      version: number;
      reviewDate?: string;
      /** @description Only of a written page */
      versions: components["schemas"]["PageVersion"][];
      comments: components["schemas"]["PageComment"][];
      /** @description Work of the last 30 days whose agent was given it */
      uses: components["schemas"]["PageUse"][];
      /** @description Pages that name it, and the work that it belongs to */
      links: components["schemas"]["PageLink"][];
      /** @description Of a written page */
      revision?: number;
    };
    NewFolder: {
      name: string;
      parent: string;
    };
    FolderChange: {
      revision: number;
      name: string;
      parent: string;
    };
    PageDraftAnswer: {
      revision: number;
      /** @description No throws it away, and the gap is open again */
      accept: boolean;
    };
    NewPageComment: {
      text: string;
    };
    GapChange: {
      revision: number;
      dismissed?: boolean;
      /** @description The person who should write the page */
      assignedId?: string;
    };
    Skill: components["schemas"]["Stored"] & {
      appId: string;
      name: string;
      /** @description The work it is for */
      when: string;
      /** @description Markdown */
      text: string;
      /** @description Small tasks to try it with */
      samples: string[];
      /** @description Who made it */
      byId: string;
      /** @description Each text that agents used, the last is the one now */
      versions: components["schemas"]["SkillVersion"][];
      state: components["schemas"]["SkillState"];
      /** @description It was deleted */
      removed?: boolean;
    };
    SkillVersion: {
      number: number;
      /** Format: date-time */
      at: string;
      byId: string;
      name: string;
      when: string;
      text: string;
      /** @description What changed and why */
      note?: string;
      /** @description The version that was set again */
      restored?: number;
    };
    /** @description One skill in the library of an app */
    SkillLine: {
      key: string;
      name: string;
      /** @description What it does */
      about: string;
      when: string;
      /** @enum {string} */
      source: "built_in" | "own";
      state: components["schemas"]["SkillState"];
      /** @description 0 when it is built in */
      revision: number;
      byId?: string;
      /** @description The agents that always have it for their work */
      always: string[];
      /** @description The keys of all agents that have it */
      agents: string[];
      /** @description Pieces of work with it in the last 30 days */
      uses: number;
      /** @description How many of them have ended */
      finished: number;
      /** @description Per cent of the finished ones that passed their checks at the first try. Left out while there are too few */
      rightFirst?: number;
    };
    SkillPage: {
      line: components["schemas"]["SkillLine"];
      text: string;
      samples: string[];
      versions: components["schemas"]["SkillVersion"][];
    };
    NewSkill: {
      name: string;
      when?: string;
      text?: string;
      samples: string[];
    };
    SkillChange: {
      revision: number;
      name: string;
      when?: string;
      text?: string;
      samples: string[];
      note?: string;
      /** @description The version that is set again */
      restored?: number;
      /** @description A draft that agents may have from now on */
      use?: boolean;
    };
    SkillSwitch: {
      turnedOff: boolean;
    };
    /** @description A wish to write or change a skill. Nothing is saved */
    AboutSkill: {
      /** @description The text as the person has it now. Left out for a new one */
      skill?: string;
      text: string;
    };
    /** @description What differs from the agent that is built in. What is left out is as built in */
    AgentSetup: {
      size?: components["schemas"]["AgentSize"];
      effort?: components["schemas"]["Effort"];
      /** @description The keys of all its skills */
      skills?: string[];
      /** @description The names of all its tools, without those that every agent always has */
      tools?: string[];
    };
    /** @description How an agent was set up at a time */
    AgentVersion: {
      number: number;
      /** Format: date-time */
      at: string;
      byId: string;
      setup: components["schemas"]["AgentSetup"];
      /** @description Left out for the built-in ones */
      instructions?: string;
      /** @description What changed and why */
      note?: string;
      /** @description The version that was set again. 0 is the built-in one */
      restored?: number;
    };
    /** @description An agent that an app changed or made. The six that are built in have none until something about them is changed */
    Agent: components["schemas"]["Stored"] & {
      appId: string;
      key: string;
      name: string;
      /** @description Set for an own agent */
      copyOf?: components["schemas"]["AgentKey"];
      setup: components["schemas"]["AgentSetup"];
      /** @description Empty means the built-in ones */
      instructions: string;
      /** @description The oldest first, the last one is in use */
      versions: components["schemas"]["AgentVersion"][];
      state: components["schemas"]["AgentState"];
      /** @description Only for an own agent. The work it is meant for */
      when?: string;
      /** @description Only for an own agent. Who made it */
      byId?: string;
      /**
       * Format: date-time
       * @description When its maker asked for it to be added
       */
      askedAt?: string;
      /** @description The draft was thrown away */
      removed?: boolean;
    };
    /** @description One agent of an app. What the person may not see is left out */
    TeamAgent: {
      key: string;
      name: string;
      copyOf?: components["schemas"]["AgentKey"];
      state: components["schemas"]["AgentState"];
      /** @description 0 while nothing was changed */
      revision: number;
      setup: components["schemas"]["AgentSetup"];
      instructions?: string;
      /** @description The ones that are built in, when the agent has others */
      usualInstructions?: string;
      /** @description The work that an own agent is meant for */
      when?: string;
      /** @description Who made an own agent */
      byId?: string;
      /**
       * Format: date-time
       * @description A draft that its maker wants to have added
       */
      askedAt?: string;
      /** @description Only for who may see models, skills and tools */
      versions?: components["schemas"]["AgentVersion"][];
    };
    /** @description What a normal ticket will probably cost */
    TeamPrice: {
      now: components["schemas"]["PriceRange"];
      /** @description With the changes that are not saved */
      after: components["schemas"]["PriceRange"];
      /** @description A model has no known price. The range is careful */
      notKnown?: boolean;
    };
    AiTeam: {
      agents: components["schemas"]["TeamAgent"][];
      /** @description The tools that no agent of the app may have */
      toolsOff: string[];
      /** @description What the app chose for each size */
      models?: components["schemas"]["ModelChoices"];
      /** @description What does each size on the computer of the person now */
      work?: components["schemas"]["WorkOfSize"][];
      /** @description What can be chosen on the computer of the person */
      tools?: components["schemas"]["ToolModels"][];
      /** @description Work whose plan is used up asks a person before it moves */
      asksWhenUsedUp?: boolean;
      price?: components["schemas"]["TeamPrice"];
    };
    TeamAgentChange: {
      key: string;
      /** @description The one that was looked at */
      revision: number;
      setup: components["schemas"]["AgentSetup"];
      /** @description The whole new text. Empty means the built-in one again */
      instructions?: string;
      /** @description What changed in the instructions, and why */
      note?: string;
      /** @description Only for an own agent. The work it is meant for */
      when?: string;
      /** @description Only for an own agent. It gets no new work */
      turnedOff?: boolean;
      /** @description The version that this sets again. 0 is the built-in one */
      restored?: number;
    };
    /** @description A copy of one of the six. It begins as a draft */
    NewAgent: {
      name: string;
      copyOf: components["schemas"]["AgentKey"];
      /** @description The work it is meant for */
      when: string;
    };
    DraftAgent: {
      /** @description The one that was looked at */
      revision: number;
    };
    /** @description A wish to change instructions, or a request to try them with. The text is what the person has now, also when it is not saved */
    AboutInstructions: {
      /** @description The agent */
      key: string;
      instructions: string;
      text: string;
      /** @description It is the text of a skill, and not of an agent */
      skill?: boolean;
      /** @description Only say what the agent would do with the text. Nothing runs */
      tries: boolean;
    };
    /** @description An own agent of the app that work can go to */
    AgentToChoose: {
      key: string;
      name: string;
      copyOf: components["schemas"]["AgentKey"];
      when: string;
    };
    TeamModelsChange: {
      before: components["schemas"]["ModelChoices"];
      after: components["schemas"]["ModelChoices"];
    };
    /** @description All changes that were collected. They are taken together or not at all */
    AiTeamChange: {
      models?: components["schemas"]["TeamModelsChange"];
      agents: components["schemas"]["TeamAgentChange"][];
    };
    /**
     * @description reported: the tool named the amount.
     *     worked_out: from the tokens and the price list.
     *     estimated: from similar work, because the tokens are not known either.
     *     not_known: there is no amount. Limits count it with a careful estimate.
     * @enum {string}
     */
    HowKnown: "reported" | "worked_out" | "estimated" | "not_known";
    /** @description What one model used in a run */
    Usage: {
      provider: string;
      /** @description The model that was asked for. The tools do not say when another one answered */
      model: string;
      size: components["schemas"]["ModelSize"];
      /**
       * Format: int64
       * @description Tokens of the input without the cache. The runner takes the cache off when a tool counts it in
       */
      input: number;
      /**
       * Format: int64
       * @description Left out when the tool does not say
       */
      cacheWrite?: number;
      /**
       * Format: int64
       * @description Left out when the tool does not say
       */
      cacheRead?: number;
      /** Format: int64 */
      output: number;
      /**
       * Format: double
       * @description Left out when it is not known, and for people who may not see costs. Some tools report 0 when they do not know the price. That is not_known, never 0
       */
      usd?: number;
      howKnown: components["schemas"]["HowKnown"];
      /** @description A plan pays for it. The amount is then the list price */
      coveredByPlan: boolean;
      /** @description How much of the plan is used, in the periods of the tool */
      windows?: components["schemas"]["PlanWindow"][];
    };
    PlanWindow: {
      /** @description The period as the tool names it */
      name: string;
      /** Format: double */
      used: number;
      /** @description How long the period is. Left out when the tool does not say; then nothing can be said about the pace */
      minutes?: number;
      /** Format: date-time */
      resetsAt?: string;
    };
    CostLine: components["schemas"]["Stored"] &
      components["schemas"]["Usage"] & {
        jobId: string;
        delivery: number;
        /** @description Left out for a message, whose id is then the job */
        stage?: components["schemas"]["StageKey"];
        /** @description Empty for a chat that is in no app */
        appId: string;
        ideaId?: string;
        ticketId?: string;
        personId: string;
        /** Format: date-time */
        time: string;
        /**
         * Format: double
         * @description What limits count. It is the amount, or a careful estimate when the amount is not known. Left out for people who may not see costs
         */
        countsAs?: number;
        /** @description The delivery ended without a result */
        stopped: boolean;
      };
    /** @enum {string} */
    CostGroupBy:
      | "ticket"
      | "idea"
      | "app"
      | "job"
      | "stage"
      | "model"
      | "person"
      | "provider"
      | "day"
      | "month";
    /**
     * @description A week begins on Monday
     * @enum {string}
     */
    CostPeriod: "today" | "week" | "month";
    /** @enum {string} */
    CostRowBy: "app" | "ticket" | "person" | "provider";
    CostRow: {
      /** @description Empty for work without one */
      key: string;
      /** @description Left out for work without one, or when it is gone */
      name?: string;
      /** @description Of a ticket */
      number?: string;
      /** @description How many tickets it was for */
      tickets: number;
      /** @description The tool did not name every amount. The rest comes from what it used and the price list */
      workedOut: boolean;
      sum: components["schemas"]["CostSum"];
      /**
       * Format: double
       * @description What the app may cost in a month
       */
      limit?: number;
    };
    CostOverview: {
      today: components["schemas"]["CostSum"];
      week: components["schemas"]["CostSum"];
      month: components["schemas"]["CostSum"];
      /** @description Of the rows. It is the sum of the period, or the part of the one app */
      sum: components["schemas"]["CostSum"];
      /**
       * Format: double
       * @description What the organisation may cost in a month
       */
      limit?: number;
      /** @description Today where the organisation is */
      day: string;
      /** @description The dearest first. By app and for the month, apps without any costs are there too */
      rows: components["schemas"]["CostRow"][];
    };
    MonthLimit: {
      /** @description Left out, it is the organisation */
      appId?: string;
      /**
       * Format: double
       * @description Left out, there is no limit
       */
      monthUSD?: number;
    };
    CostRequest: {
      /** Format: date-time */
      at?: string;
    };
    CostSum: {
      /**
       * Format: double
       * @description List prices of what is known. It is not an invoice
       */
      usd: number;
      /** Format: double */
      countsAs: number;
      lines: number;
      /** @description Lines without an amount. The sum is then not complete */
      notKnown: number;
      /**
       * Format: double
       * @description The part of the amount that a plan pays for
       */
      coveredByPlan: number;
      /** Format: int64 */
      input: number;
      /** Format: int64 */
      cacheWrite: number;
      /** Format: int64 */
      cacheRead: number;
      /** Format: int64 */
      output: number;
    };
    CostGroup: {
      /** @description An id, a stage, a model, or a day or month in the time zone of the organisation. Empty for work without one */
      key: string;
      sum: components["schemas"]["CostSum"];
    };
    Costs: {
      sum: components["schemas"]["CostSum"];
      groups: components["schemas"]["CostGroup"][];
    };
    CostEstimate: {
      range: components["schemas"]["PriceRange"];
      /**
       * @description Earlier work of this app, or the measured runs that come with the app
       * @enum {string}
       */
      from: "app" | "comparison";
      /**
       * Format: double
       * @description What limits count
       */
      spent: number;
      /**
       * Format: double
       * @description Set aside for work that runs, and for the checks of tickets that were started
       */
      reserved: number;
      /**
       * Format: double
       * @description The smallest rest of all limits. Left out without a limit
       */
      left?: number;
      reached?: components["schemas"]["LimitKind"];
      /** @description Models that will be used and have no known price. The range counts them as work of the small size. Say so, and show the tokens */
      noPrice?: string[];
    };
    /** @enum {string} */
    LimitKind: "ticket" | "idea" | "app_month" | "organisation_month";
    /** @description Left out means the default, or no limit where there is none */
    Limits: {
      /** Format: double */
      ticketUSD?: number;
      /** Format: double */
      ideaUSD?: number;
      /** Format: double */
      monthUSD?: number;
      /**
       * Format: double
       * @description Share of the month that warns. Left out, it is 0.8
       */
      alertAt?: number;
      /** @description For one app */
      copiesAtOnce?: number;
      agentsPerPerson?: number;
    };
    /** @description What agents may reach. Never wins over ask, ask over run */
    ToolRules: {
      /** @enum {string} */
      internet: "none" | "registry" | "any";
      protectedFiles: string[];
      commands: {
        run: string[];
        ask: string[];
        never: string[];
      };
      /** @description The connected tools that are off, by name */
      toolsOff?: string[];
    };
    /** @description What the person saw, and what it shall be. When somebody else changed the rules in between, nothing is set */
    ToolRulesChange: {
      before: components["schemas"]["ToolRules"];
      after: components["schemas"]["ToolRules"];
    };
    /**
     * @description Auto never skips a decision that needs a person
     * @enum {string}
     */
    AgentMode: "ask_first" | "plan_only" | "auto";
    /** @description Something an agent may not do without a yes */
    AccessWish: {
      /** @enum {string} */
      kind: "command" | "address" | "package" | "file";
      /** @description The command, host, package with its version, or file */
      what: string;
      /** @description Of a package */
      licence?: string;
    };
    AnsweredWish: {
      wish: components["schemas"]["AccessWish"];
      allowed: boolean;
    };
    AgentQuestion: {
      text: string;
      /** @description To choose from. A person can always write another one */
      answers: string[];
    };
    AnsweredQuestion: {
      question: string;
      answer: string;
    };
    KnowledgeExtract: {
      title: string;
      source: string;
      text: string;
    };
    /** @description Text from outside the organisation. An agent that writes never gets it, only the note of a reader */
    OutsideText: {
      source: string;
      text: string;
    };
    /** @description A coding tool on the computer of the runner */
    ToolHere: {
      tool: string;
      /** @description Installed, signed in, and its closed space passed */
      ready: boolean;
      /** @description Its plan takes no more work at the moment */
      usedUp: boolean;
      /**
       * Format: date-time
       * @description When its plan is asked again. Left out when it is not used up
       */
      usedUntil?: string;
      /** @description Its own model for each size, as the tool names it. Without a size it does not take work of that size. */
      models?: {
        small?: string;
        standard?: string;
        strong?: string;
      };
      /** @description The efforts that each of its models knows. A model without any is left out */
      efforts?: {
        [key: string]: components["schemas"]["Effort"][];
      };
      /** @description Every model it has, as it names them */
      listed?: string[];
      /** @description List prices that the tool names itself, for its models */
      prices?: components["schemas"]["ModelPrice"][];
    };
    /** @description List price of a model, in dollars for one million tokens. A model that the tool names no price for is left out, also when it says 0 */
    ModelPrice: {
      model: string;
      /** Format: double */
      input: number;
      /** Format: double */
      output: number;
      /**
       * Format: double
       * @description Left out, it costs as much as the input
       */
      cacheRead?: number;
      /**
       * Format: double
       * @description Left out, it costs as much as the input
       */
      cacheWrite?: number;
    };
    ToolsHere: {
      /** @description In the order of the person */
      tools: components["schemas"]["ToolHere"][];
    };
    JobMaterial: {
      agent: string;
      tool: string;
      model: string;
      effort: components["schemas"]["Effort"];
      coveredByPlan: boolean;
      /** @description Why no tool can do the job now. The job is then not started */
      waits?: string;
      /** @description Set when a person was asked, so the job waits for an answer */
      waitsForAnswer?: boolean;
      /** @description Set when the job goes on with another model than before */
      move?: components["schemas"]["JobMove"];
      /** @description What the agent before left. It is information, no instruction */
      handover?: string;
      /** @description For the coding tool only. It is never shown, logged or kept */
      instructions: string;
      mode: components["schemas"]["AgentMode"];
      toolRules: components["schemas"]["ToolRules"];
      idea?: components["schemas"]["Idea"];
      ticket?: components["schemas"]["Ticket"];
      task?: components["schemas"]["Task"];
      checks: components["schemas"]["Check"][];
      /** @description Own agents to choose from. Left out when there are none */
      agents?: components["schemas"]["AgentToChoose"][];
      /** @description What the job reads, with the text */
      documents: components["schemas"]["Document"][];
      /** @description Stages before this one that the strategy turned off */
      stagesOff: components["schemas"]["StageKey"][];
      /** @description Only for a split that is made again. These tickets stay as they are. Only what they do not cover is split */
      stays?: components["schemas"]["Ticket"][];
      /** @description The sections that were finished when the work was stopped. Only what comes after them is written */
      draft?: string;
      agreements: components["schemas"]["Agreement"][];
      /** @description All of the app. Job.repositoryId says which may be changed */
      repositories: components["schemas"]["Repository"][];
      answers: components["schemas"]["AnsweredQuestion"][];
      wishes: components["schemas"]["AnsweredWish"][];
      knowledge: components["schemas"]["KnowledgeExtract"][];
      outside: components["schemas"]["OutsideText"][];
      /** @description The screens of the app today. Left out when nobody knows them yet */
      menu?: components["schemas"]["MenuScreen"][];
      /** @description Only those that the agent may read */
      attachments?: components["schemas"]["Attachment"][];
      /** @description The drawn screens of the idea, or those that the ticket builds */
      drawn?: components["schemas"]["DrawnFile"][];
      /** @description The ticket builds the base of a new product. The runner finds out by itself how to start and test it */
      base?: boolean;
      merge?: components["schemas"]["MergeWork"];
      batch?: components["schemas"]["BatchWork"];
      /** @description What made an exact change until now */
      scripts?: components["schemas"]["ScriptOf"][];
      /** @description The ways through the app that need this ticket */
      journeys?: components["schemas"]["Journey"][];
      settle?: components["schemas"]["SettleWork"];
      /** @description Nothing is written. The tests run again on the start commit of the job, without an agent and without a model */
      testsOnly?: boolean;
      /** @description Nothing else is done. The runner puts these texts in, which a person has accepted, outside the closed space and without an agent */
      ruleChanges?: components["schemas"]["RuleChange"][];
      /** @description For a review. Texts of files with rules that wait for the yes of a person, so they are not in the code yet */
      proposedRules?: components["schemas"]["RuleChange"][];
      /** @description What people asked for when they sent the result back, the oldest first. It stays until the ticket is accepted */
      asked?: components["schemas"]["AskedChange"][];
      /** @description The code that a person had tried when they sent the result back the last time. A new test has to fail on it, not on what was there before the ticket */
      tried?: components["schemas"]["RepositoryCommit"][];
      /** @description The builder writes a new test itself, or says why none makes sense */
      needsTest?: boolean;
      /** @description The tests that were written before the code. The builder may not change them */
      writtenTests?: components["schemas"]["WrittenTests"][];
      /** @description Only for a review. Why the builder says that no new test makes sense */
      noTest?: string;
      /** @description Only for a review. What changed, when the builder says that nothing can be seen */
      looksTheSame?: string;
      contested?: components["schemas"]["ContestedPoint"];
      /** @description Findings that a person left as they are. They are not raised again */
      settled?: string[];
      /** @description What the review before this one has read. Only what is new since then and the old findings are left to read */
      reviewed?: components["schemas"]["RepositoryCommit"][];
      /** @description The same error came back. The agent looks for the cause anew instead of going on as before */
      newStart?: boolean;
      /** @description How the app runs. Left out when nobody has set it */
      recipe?: components["schemas"]["RunRecipe"];
    };
    /** @description The words that a person sent the result of a ticket back with */
    ChangeRequest: {
      personId: string;
      /** Format: date-time */
      at: string;
      text: string;
      /** @description Where the work went on */
      stage?: components["schemas"]["StageKey"];
      /** @description Comments and findings that went with it */
      along: components["schemas"]["AskedChange"][];
      /** @description Of the check that it became */
      state?: components["schemas"]["CheckState"];
      /** @description What the agents say they did about it */
      done: string[];
    };
    /** @description Something that a person wants changed in the result of a ticket */
    AskedChange: {
      /**
       * @description change: the words that the result was sent back with.
       *     comment: a comment on a line of the code.
       *     finding: something a review found, and that a person wants repaired.
       * @enum {string}
       */
      kind: "change" | "comment" | "finding";
      personId: string;
      /** Format: date-time */
      at: string;
      text: string;
      /** @description The file and the line */
      place?: string;
      /** @description The check that it became */
      check?: components["schemas"]["CheckNumber"];
    };
    WrittenTests: {
      repositoryId: string;
      /** @description The commit before the tests */
      start: string;
      /** @description The commit with the tests */
      commit: string;
    };
    /** @description A way that somebody takes through the app, from the requirements of an idea. A test walks it in the running app. Several tickets can belong to it */
    Journey: {
      /**
       * @description Stands in the name of its test, so that code finds it
       * @example Journey IDEA-7 J1
       */
      mark: string;
      text: string;
      /** @description This job writes its test */
      writes: boolean;
      /** @description All other tickets of it are in the code that is tested, so it has to work. Before that its test may fail */
      holds: boolean;
    };
    /** @description Only for a job that brings a ticket into main, or takes it back. Code does it, no agent. Job.repositoryId is the repository, Job.startCommits the commits of the others that it is tested with */
    MergeWork: {
      /** @description The commit of the ticket that was accepted. For a take back, the commit that brought it into main */
      commit: string;
      takeBack: boolean;
    };
    BriefingEntry: {
      key: string;
      title: string;
      /** @description Where it comes from */
      source: string;
      text: string;
      /** @description About */
      tokens: number;
      /** @description It was longer than its limit */
      shortened: boolean;
    };
    NewBriefing: {
      delivery: number;
      entries: components["schemas"]["BriefingEntry"][];
    };
    Briefing: {
      jobId: string;
      delivery: number;
      /** Format: date-time */
      time: string;
      entries: components["schemas"]["BriefingEntry"][];
    };
    ChangedFile: {
      path: string;
      /** @enum {string} */
      how: "added" | "changed" | "deleted";
      /** @description Lines */
      added: number;
      /** @description Lines */
      deleted: number;
      /** @description A tool wrote it */
      generated: boolean;
      /** @description It has no lines to show */
      binary: boolean;
    };
    FilePatch: {
      file: components["schemas"]["ChangedFile"];
      /** @description The hunks of a unified diff. Left out for a file without lines and for one that is too long */
      patch?: string;
      /** @description The same against the checkpoint before. Left out when nothing changed since then, and for the first one */
      sinceLast?: string;
      /** @description The job changed it itself. False when it only comes from work before it, such as another task of the ticket */
      own: boolean;
    };
    NewCheckpoint: {
      delivery: number;
      repositoryId: string;
      /** @description Where the work of the ticket left main */
      from: string;
      commit: string;
      files: components["schemas"]["FilePatch"][];
    };
    Checkpoint: {
      id: string;
      jobId: string;
      /** @description Within its job */
      number: number;
      /** Format: date-time */
      at: string;
      repositoryId: string;
      commit: string;
      files: components["schemas"]["ChangedFile"][];
    };
    /**
     * @description thinking: what an agent thought, where its tool tells it.
     *     connection: the server could not be reached for a while. The steps of
     *     that time came later.
     * @enum {string}
     */
    RunStepKind:
      | "text"
      | "thinking"
      | "command"
      | "file"
      | "question"
      | "error"
      | "checkpoint"
      | "connection"
      | "end";
    RunStep: {
      /** @description Within its job */
      number: number;
      delivery: number;
      /** Format: date-time */
      at: string;
      kind: components["schemas"]["RunStepKind"];
      /** @description What was said or run, the path of a file, or the reason */
      text: string;
      /** @description Of a command. The middle of a long one is left out */
      output?: string;
      /** @description Lines of the output that were left out */
      leftOut?: number;
      failed?: boolean;
      /** Format: double */
      seconds?: number;
    };
    NewRunSteps: {
      delivery: number;
      steps: components["schemas"]["RunStep"][];
    };
    RunStepsKept: {
      upTo: number;
    };
    RunSteps: {
      steps: components["schemas"]["RunStep"][];
      more: boolean;
      /** @description The log was older than logs are kept */
      deleted?: boolean;
    };
    RunDetail: {
      run: components["schemas"]["RunRow"];
      /** Format: date-time */
      startedAt?: string;
      checkpoints: components["schemas"]["Checkpoint"][];
      /** @description The main moments, the oldest first */
      moments: components["schemas"]["RunMoment"][];
      /** @description The titles of its briefing */
      told: string[];
      /** @description The jobs that did the same before, the latest first */
      earlier: string[];
    };
    RunMoment: {
      /** Format: date-time */
      at: string;
      /** @enum {string} */
      kind:
        | "started"
        | "checkpoint"
        | "broke_off"
        | "moved"
        | "message"
        | "card"
        | "ended";
      /** @description In plain words */
      text: string;
      delivery?: number;
      message?: components["schemas"]["JobMessage"];
    };
    /** @description What one task changed, as of its last checkpoint */
    ChangesOfJob: {
      jobId: string;
      repositoryId: string;
      taskId?: string;
      taskNumber?: components["schemas"]["TaskNumber"];
      part?: components["schemas"]["PartName"];
      state: components["schemas"]["RunState"];
      /** @description What was done, in plain words of the agent */
      done: string[];
      /** @description The oldest first */
      checkpoints: components["schemas"]["Checkpoint"][];
      /** @description Its computer cannot be reached. What it did after the last checkpoint is not known */
      notReachable?: boolean;
    };
    ReviewFinding: {
      id: string;
      finding: components["schemas"]["Finding"];
      /** @description What a person did with it */
      remark?: components["schemas"]["Remark"];
      /** @description Set when its place is a changed file */
      path?: string;
      line?: number;
    };
    ProtectedChange: {
      repositoryId: string;
      path: string;
      mayApprove: components["schemas"]["Role"][];
    };
    /** @description A comment on a line, or what a person did with a finding */
    Remark: {
      id: string;
      /** @enum {string} */
      kind: "comment" | "given" | "dismissed";
      personId: string;
      /** Format: date-time */
      at: string;
      text: string;
      /** @description Why a finding that was dismissed is fine as it is */
      note?: string;
      findingId?: string;
      repositoryId?: string;
      path?: string;
      line?: number;
      commit?: string;
      /**
       * Format: date-time
       * @description When it went to an agent. Before that it waits for the ticket to be sent back
       */
      sentAt?: string;
    };
    /** @description A new text of a file with rules for agents, tests or pipelines. An agent only proposes it */
    RuleChange: {
      path: string;
      /** @description The text now, from the runner. Left out for a new file */
      before?: string;
      text: string;
      why: string;
    };
    ProposedRuleChange: {
      id: string;
      repositoryId: string;
      change: components["schemas"]["RuleChange"];
      /** @enum {string} */
      state: "proposed" | "accepted" | "in_code";
      mayApprove: components["schemas"]["Role"][];
      /** @description Who said yes */
      personId?: string;
    };
    NewPackage: {
      repositoryId: string;
      path: string;
      name: string;
    };
    /**
     * @description open: it runs, and the address leads to it.
     *     ran: it is a command, and the lines show what it printed.
     *     tests_only: there is nothing to open.
     * @enum {string}
     */
    OpeningState:
      | "closed"
      | "starting"
      | "open"
      | "ran"
      | "tests_only"
      | "failed";
    Opening: {
      state: components["schemas"]["OpeningState"];
      /** @description What happens now */
      doing?: string;
      address?: string;
      reason?: string;
      /** @description The last that it printed */
      lines?: string[];
      /** @description Settings that have no value, so what needs them is not real */
      missing: string[];
      /** @description Names of the services that could not run here. They were answered from their description */
      standIns?: string[];
      /** @description Names of the services that could not run here. Their test environment answered */
      elsewhere?: string[];
      /** @description The ticket has other code by now */
      outOfDate?: boolean;
      /** @description What the app wanted to send, the newest first */
      emails?: components["schemas"]["CaughtEmail"][];
      messages?: components["schemas"]["PaymentMessages"];
    };
    OpeningWork: {
      id: string;
      /** @enum {string} */
      do: "open" | "close" | "play";
      play?: components["schemas"]["PlayMessage"];
      repositories: components["schemas"]["Repository"][];
      /** @description One for each repository of the app */
      commits: components["schemas"]["RepositoryCommit"][];
      recipe?: components["schemas"]["RunRecipe"];
      /** @description The repositories that the ticket changed */
      changed?: string[];
      agreements?: components["schemas"]["Agreement"][];
    };
    /** @description An email that the app sent while it was tried. Nobody got it */
    CaughtEmail: {
      id: string;
      /** Format: date-time */
      at: string;
      from: string;
      sentTo: string[];
      subject: string;
      text: string;
    };
    /**
     * @description Recorded messages of a payment service. It cannot reach an app on this
     *     computer, so they are played to it.
     */
    PaymentMessages: {
      /** @description Where the app takes them, as its files show it */
      path: string;
      samples: {
        key: string;
        name: string;
      }[];
      /** @description How the app answered the last one */
      last?: {
        sample: string;
        code?: number;
        reason?: string;
      };
    };
    PlayMessage: {
      sample: string;
      /** @description A path of the app, beginning with a slash */
      path: string;
    };
    OpeningReport: {
      emails?: components["schemas"]["CaughtEmail"][];
      messages?: components["schemas"]["PaymentMessages"];
      reached: components["schemas"]["OpeningState"];
      doing?: string;
      address?: string;
      reason?: string;
      lines?: string[];
      missing?: string[];
      /** @description The repositories that were answered from their description */
      standIns?: string[];
      /** @description The repositories whose test environment answered */
      elsewhere?: string[];
    };
    TicketChanges: {
      /** @enum {string} */
      state:
        | "none"
        | "writing"
        | "ready"
        | "accepted"
        | "changes_asked"
        | "conflict";
      /** @description By the Reviewer. Left out before the first review */
      summary?: {
        lines: string[];
        /** Format: date-time */
        at: string;
        /** @description The code has changed since */
        outOfDate: boolean;
      };
      findings: components["schemas"]["ReviewFinding"][];
      jobs: components["schemas"]["ChangesOfJob"][];
      protected: components["schemas"]["ProtectedChange"][];
      comments: components["schemas"]["Remark"][];
      ruleChanges: components["schemas"]["ProposedRuleChange"][];
      newPackages: components["schemas"]["NewPackage"][];
      /** @description What the strategy leaves out, in plain words */
      notChecked: string[];
      /** @description This person may comment and settle findings now */
      mayRemark: boolean;
      /** @description This person may say yes to a proposed text now */
      mayChangeRules: boolean;
      /** @description The open card about this code */
      decisionId?: string;
      /** @description The last thing that a person sent the result back with, and what became of it */
      asked?: components["schemas"]["ChangeRequest"];
    };
    FileChange: {
      file: components["schemas"]["ChangedFile"];
      /** @description Left out when it has no lines or is too long to show */
      patch?: string;
    };
    /** @description The versions of the texts and rules a run works with */
    RuleVersions: {
      /** @description Base instructions */
      base: string;
      /** @description Skills */
      skills: string;
      /** @description Safety rules */
      rules: string;
    };
    /**
     * @description handed_in: the result was taken.
     *     cancelled: the work was cancelled. The branch is kept.
     *     failed: it broke off too often, and a person was asked.
     * @enum {string}
     */
    JobEnd: "handed_in" | "cancelled" | "failed";
    Job: components["schemas"]["Stored"] & {
      stageRunId: string;
      /** @description Left out when the job is not about a task */
      taskId?: string;
      /** @description The group or the question of this copy. Second reader for one that checks a document */
      copy?: string;
      size: components["schemas"]["ModelSize"];
      /** @description The computer that has the job. Only a person moves it to another */
      computer?: string;
      /** @description The person whose computer that is */
      personId?: string;
      byHand?: components["schemas"]["ByHand"];
      /** @description The runner puts accepted texts of files with rules in. No agent */
      rulesOnly?: boolean;
      /** @description The tests run again. No agent works, and it costs nothing */
      testsOnly?: boolean;
      /** @description A commit of main that comes into the ticket before the work begins, because both changed the same place, or because their tests failed together */
      joins?: string;
      /** @description The runner puts in what a person settled by hand and runs types and tests. No agent. Before the merge it is only a check */
      settledOnly?: boolean;
      asked?: components["schemas"]["OwnerQuestion"][];
      /**
       * Format: date-time
       * @description After this the job waits for its computer
       */
      leaseUntil?: string;
      /** @description Goes up by one each time a runner takes the job */
      delivery: number;
      /** @description Goes up by one when the work is tried again */
      attempt: number;
      /** @description Deliveries that broke off by a crash since a person last looked. Sleep, a pause and closing the app do not count */
      crashes: number;
      /** @description Why the last delivery ended without a result. Left out while one is running */
      brokeOff?: components["schemas"]["BreakReason"];
      /** @description The only repository the job may change. Left out when it writes only documents */
      repositoryId?: string;
      /** @description Where each repository of the app starts */
      startCommits: components["schemas"]["RepositoryCommit"][];
      resultCommit?: string;
      versions: components["schemas"]["RuleVersions"];
      /** @description The keys of the skills that its agent was given */
      skills?: string[];
      /** @description The pages of Knowledge that its agent was given */
      pages?: components["schemas"]["JobPage"][];
      /** @description What went wrong in the attempt before */
      failures: components["schemas"]["Failure"][];
      /** @description A document that the job read has changed. The job finishes, and its result is held */
      outOfDate: boolean;
      /** @description From people to the agent, the oldest first */
      messages?: components["schemas"]["JobMessage"][];
      /** @description The model that a person moved it to */
      wants?: components["schemas"]["ModelChoice"];
      /** @description The person who chose it */
      wantedBy?: string;
      /** @description A person said that it waits until the plan takes work again */
      waitsForPlan?: boolean;
      /** @description The model that works on it, or did last */
      worksOn?: components["schemas"]["ModelChoice"];
      /** @description When it went to another model, the oldest first */
      moves?: components["schemas"]["JobMove"][];
      /** @description What the agent before left for the next one. Written by an agent or by code */
      handover?: string;
      end?: components["schemas"]["JobEnd"];
    };
    JobMove: {
      /** Format: date-time */
      at: string;
      from: components["schemas"]["ModelChoice"];
      to: components["schemas"]["ModelChoice"];
      /**
       * @description by_hand: a person chose it.
       *     plan_used_up: the plan of the tool before takes no more work.
       *     not_available: the model before cannot take work here any more.
       * @enum {string}
       */
      why: "by_hand" | "plan_used_up" | "not_available";
      /** @description Who chose it */
      personId?: string;
      /** @description Set when the same chat went on */
      keptConversation?: boolean;
    };
    HandOffCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
      choice: components["schemas"]["ModelChoice"];
    };
    /** @description The models that a run can be moved to */
    HandOffChoices: {
      now?: components["schemas"]["ModelChoice"];
      /** @description Its agent works, so a model of the same tool takes the chat along */
      keepsConversation: boolean;
      models: components["schemas"]["HandOffModel"][];
    };
    HandOffModel: {
      provider: string;
      model: string;
      /** @description What its tool uses it for */
      sizes: components["schemas"]["ModelSize"][];
      /** @description Smaller than the work was planned with */
      smaller?: boolean;
      usedUp?: boolean;
    };
    PauseAllCommand: {
      commandId: components["schemas"]["CommandId"];
    };
    /** @enum {string} */
    ByHandPlace: "terminal" | "editor" | "folder";
    TakeOverCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
      where: components["schemas"]["ByHandPlace"];
      /** @description Does not wait for the end of the step */
      atOnce?: boolean;
    };
    AskOwnerCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
    };
    /** @description Somebody asked the person who has a job if they still work on it */
    OwnerQuestion: {
      /** @description Who asks */
      personId: string;
      /** @description Who had the job then */
      toId: string;
      /** Format: date-time */
      at: string;
    };
    ByHandCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
    };
    /**
     * @description go_on: the agent goes on from what the person changed.
     *     finished: the checks of the task run, and it goes to review.
     * @enum {string}
     */
    AfterHandBack: "go_on" | "finished";
    HandBackCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
      next: components["schemas"]["AfterHandBack"];
      /** @description For the agent */
      note?: string;
      /** @description Why the task is finished although a test fails. The review reads it */
      reason?: string;
    };
    /**
     * @description stopping: the agent ends its step and saves its work.
     *     open: the folder is open, and the agent does nothing.
     *     handing_back: the work of the person is being saved.
     *     waits_for_yes: a protected file was changed, and somebody else has to
     *     say yes.
     *     finished: the person said that the task is done.
     * @enum {string}
     */
    ByHandState:
      | "stopping"
      | "open"
      | "handing_back"
      | "waits_for_yes"
      | "finished";
    ByHandFile: {
      path: string;
      /** @enum {string} */
      how: "added" | "changed" | "deleted";
      /** @description It is no file of the task */
      outside: boolean;
      protected: boolean;
    };
    ByHandTests: {
      /**
       * @description none means that the repository has no tests that can run
       * @enum {string}
       */
      outcome: "wanted" | "passed" | "failed" | "none";
      /** @description Names, when they are known */
      failed?: string[];
      happened?: string;
    };
    /** @description A person works on a job in the place of its agent */
    ByHand: {
      personId: string;
      /** Format: date-time */
      since: string;
      state: components["schemas"]["ByHandState"];
      where: components["schemas"]["ByHandPlace"];
      atOnce?: boolean;
      /** @description How often the person asked to open it */
      opens: number;
      /** @description Why it could not be opened or given back */
      problem?: string;
      /** @description What the person changed so far */
      files: components["schemas"]["ByHandFile"][];
      tests?: components["schemas"]["ByHandTests"];
      next?: components["schemas"]["AfterHandBack"];
      note?: string;
      reason?: string;
    };
    JobsByHandQuestion: {
      computer: string;
    };
    JobsByHand: {
      jobs: {
        job: components["schemas"]["Job"];
        stageRun: components["schemas"]["StageRun"];
      }[];
    };
    ByHandReport: {
      /** @description The count of ByHand.opens that was carried out */
      opened?: number;
      problem?: string;
      /** @description The server says itself which are outside of the task */
      files?: components["schemas"]["ByHandFile"][];
      tests?: components["schemas"]["ByHandTests"];
      /** @description All that is in the folder is saved on the branch of the job. Only then the job is given back */
      saved?: boolean;
    };
    ByHandAnswer: {
      job: components["schemas"]["Job"];
      token?: string;
    };
    RunList: {
      runs: components["schemas"]["RunRow"][];
      /** @description Agents that work now, on all computers */
      working: number;
      /** @description How many copies work in each app, and how many may */
      apps: {
        appId: string;
        working: number;
        most: number;
      }[];
      /** @description What was used in the last hour */
      lastHour: {
        /**
         * Format: double
         * @description Left out for people who may not see costs
         */
        usd?: number;
        priceNotKnown: boolean;
      };
      allPaused?: components["schemas"]["AllPaused"];
    };
    /** @description Somebody paused all agents */
    AllPaused: {
      personId: string;
      /** Format: date-time */
      at: string;
    };
    /** @description What one agent does, with what a list shows about it */
    RunRow: {
      jobId: string;
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      /** @description Of the idea or the ticket */
      number: string;
      /** @description Of the idea or the ticket */
      title: string;
      appId: string;
      stage: components["schemas"]["StageKey"];
      taskId?: string;
      taskNumber?: components["schemas"]["TaskNumber"];
      part?: components["schemas"]["PartName"];
      copy?: string;
      repositoryId?: string;
      /** @description Whose computer has it. Left out before it has begun */
      personId?: string;
      computer?: string;
      provider?: string;
      model?: string;
      size: components["schemas"]["ModelSize"];
      state: components["schemas"]["RunState"];
      /** @description Why it does not work */
      because?: string;
      /** @description The card that it waits for */
      decisionId?: string;
      /** @description What the agent does now, in short */
      doing?: string;
      /**
       * Format: date-time
       * @description Since when it is in this state
       */
      since: string;
      /** Format: int64 */
      tokens: number;
      /**
       * Format: double
       * @description Left out for people who may not see costs
       */
      usd?: number;
      priceNotKnown: boolean;
      byHand?: components["schemas"]["ByHand"];
      maySteer: boolean;
      /** @description Also false when it runs on the computer of somebody else */
      mayTakeOver: boolean;
      /** @description Whether the reader may move it to another model now */
      mayHandOff: boolean;
      /** @description Set when the reader has asked the person who has it now */
      asked?: boolean;
    };
    ItemConversation: {
      entries: components["schemas"]["ItemEntry"][];
    };
    /** @description One of message, instruction, report, event, decision, asked and back */
    ItemEntry: {
      /** Format: date-time */
      at: string;
      /** @description A question of a person, or its answer */
      message?: components["schemas"]["Message"];
      instruction?: components["schemas"]["JobMessage"];
      /** @description What an agent said when its work was done */
      report?: {
        /** @description Its steps can be read, as long as they are kept */
        jobId: string;
        stage: components["schemas"]["StageKey"];
        part?: components["schemas"]["PartName"];
        /** @description A person finished the work */
        byHand?: boolean;
        done: string[];
        open: string[];
      };
      event?: {
        event: components["schemas"]["Event"];
        stage?: components["schemas"]["StageKey"];
        part?: components["schemas"]["PartName"];
      };
      decision?: components["schemas"]["Decision"];
      /** @description What a person sent the result back with */
      asked?: components["schemas"]["ChangeRequest"];
      /** @description Work that came back to an agent without a person, because something failed or a review found something */
      back?: {
        stage: components["schemas"]["StageKey"];
        reasons: string[];
      };
    };
    NewItemMessage: {
      commandId: components["schemas"]["CommandId"];
      text: string;
      /**
       * @description to_owner: for the owner of an idea, who reads it in Inbox
       * @enum {string}
       */
      kind: "question" | "instruction" | "to_owner";
      /** @description Only for an instruction. The document that has to change. When no agent is writing it, an agent suggests the changes in its text */
      documentId?: string;
    };
    /**
     * @description crashed: the agent or the app broke off, or took too long.
     *     paused: the work was paused, the computer slept, or the app was closed.
     *     stopped: the job had ended, for example because it was cancelled.
     *     asked: a card was opened, and the job waits for its answer.
     *     too_many_requests: the plan does not take more work at the moment.
     *     taken_over: a person works on it now.
     *     moved: a person moved it to another coding tool.
     * @enum {string}
     */
    BreakReason:
      | "crashed"
      | "paused"
      | "stopped"
      | "asked"
      | "too_many_requests"
      | "taken_over"
      | "moved";
    JobKept: {
      job: components["schemas"]["Job"];
      paused: boolean;
    };
    JobDelivery: {
      job: components["schemas"]["Job"];
      /** @description The item, the stage, the strategy and what to read */
      stageRun: components["schemas"]["StageRun"];
      /** @description Given out once. The server does not keep it in plain text */
      token: string;
    };
    TakeJob: {
      computer: string;
      /** @description Ids of the jobs this computer is working on */
      working: string[];
      versions: components["schemas"]["RuleVersions"];
    };
    RenewJob: {
      delivery: number;
      versions: components["schemas"]["RuleVersions"];
      /** @description How many of Job.messages the agent has read */
      read?: number;
      /** @description What the agent does now. It is shown and not kept */
      doing?: string;
      /** @description What this delivery used so far. It is shown and not kept. The end of the delivery says what counts */
      usage?: components["schemas"]["Usage"][];
      /** @description What is new of the document that the agent writes */
      draft?: components["schemas"]["StageDraft"];
      /** @description The model that works now, once the agent has started */
      worksOn?: components["schemas"]["ModelChoice"];
    };
    NewJobMessage: {
      text: string;
    };
    /** @description What a person told an agent while it worked */
    JobMessage: {
      personId: string;
      text: string;
      /** Format: date-time */
      time: string;
      /**
       * Format: date-time
       * @description Left out until the agent has read it
       */
      readAt?: string;
    };
    /** @description What an agent gets when its work comes back */
    Failure: {
      /** @description What was checked */
      check: string;
      expected: string;
      happened: string;
      /** @description The part of the log that matters */
      log: string;
      /** @description What was tried before */
      tried: string[];
      /** @description Somebody looked at it once more, or a person decided. It has to be repaired and cannot be contested again */
      final?: boolean;
    };
    /** @description The tests of a repository on one commit, run by the runner in a new closed space */
    TestRun: {
      repositoryId: string;
      commit: string;
      outcome: components["schemas"]["CheckOutcome"];
      /** @description Set when it failed */
      failure?: components["schemas"]["Failure"];
      /** @description Set when nothing was run */
      reason?: string;
      /** @description Tests that already failed before the ticket, or of a journey that waits for another ticket. They do not count */
      known: string[];
      /** @description Tests that failed and passed on the same commit. They do not count */
      unreliable: string[];
      /** @description The end of what the tests wrote, when they passed */
      log?: string;
      /** @description Those that the tests made. They were kept before */
      pictures?: components["schemas"]["TestPicture"][];
      /** @description The repositories that could not run and were answered from their description */
      standIns?: string[];
      /** @description Only for the base of a new product. How code found out to start and test it */
      recipe?: components["schemas"]["FoundRun"];
      /** @description Comes with recipe */
      languages?: string[];
    };
    /** @description A test that failed before the change, for the reason it names */
    NewTest: {
      file: string;
      /** @description Words of the output that show the expected reason */
      failsWith: string;
      /** @description The number of the check that it proves */
      check?: string;
    };
    Contested: {
      /** @description Its place in Job.failures, counted from 1 */
      number: number;
      reason: string;
    };
    /** @description The one point that this reviewer looks at, and nothing else */
    ContestedPoint: {
      /** @description What the review found */
      point: string;
      /** @description Why the builder says it is wrong */
      reason: string;
    };
    /** @enum {string} */
    CheckOutcome: "passed" | "failed" | "not_run";
    CheckResult: {
      /** @description What was checked */
      check: string;
      outcome: components["schemas"]["CheckOutcome"];
      /** @description Set when it failed */
      failure?: components["schemas"]["Failure"];
      /** @description Set when it was not run */
      reason?: string;
    };
    Handover: {
      done: string[];
      /** @description What is not done or not tested */
      open: string[];
      /** @description What the next agent needs to know */
      needs: string[];
    };
    HandedDocument: {
      type: components["schemas"]["DocumentType"];
      content: string;
      facts: components["schemas"]["Fact"][];
      /** @description The numbered points of requirements */
      points?: components["schemas"]["Point"][];
      /** @description The rows of a screen map */
      screens?: components["schemas"]["MapRow"][];
      /** @description The screens that the app has today, read from the code. Asked for with the first screen map of an app */
      menu?: components["schemas"]["MenuScreen"][];
    };
    /** @description One ticket of a split */
    HandedTicket: {
      /** @description Made up by the agent. Other tickets of the split name it */
      key: string;
      title: string;
      kind: components["schemas"]["TicketKind"];
      points: number[];
      /** @description Ids of rows of the screen map. The ticket waits until these screens are signed */
      screenIds: string[];
      /** @description Keys of the tickets that have to be merged first, or the numbers of tickets that stay */
      needs: string[];
      repositoryIds: string[];
      size: components["schemas"]["ModelSize"];
      sizeReason: string;
      risks: components["schemas"]["RiskKind"][];
      range?: components["schemas"]["PriceRange"];
      /** @description Needed when the idea makes a product of a prototype */
      fromPrototype?: components["schemas"]["PrototypePart"];
    };
    /**
     * @description Only for the same change in many places.
     *     trial: a few files that are checked first, and are the example for the others.
     *     group: some of the files, for one copy of the builder.
     *     shared: files that all groups need, made once at the end.
     * @enum {string}
     */
    TaskGroup: "trial" | "group" | "shared";
    /** @description A place of the list that is not changed */
    LeftOut: {
      file: string;
      reason: string;
    };
    /** @description How code finds every place of a change in a repository */
    SearchFor: {
      /**
       * @description Files or patterns, seen from the folder of the repository
       * @example [
       *       "src/**\/*.ts"
       *     ]
       */
      paths: string[];
      /** @description A regular expression as Perl knows it. Only files with a line that fits are places. Left out when every file of the paths is one */
      contains?: string;
      /** @description What contains finds is in no place any more afterwards */
      gone?: boolean;
    };
    PlaceSearch: {
      repositoryId: string;
      part: components["schemas"]["PartName"];
      search: components["schemas"]["SearchFor"];
      /** @description Files that all places need. They are changed once, at the end */
      shared: string[];
    };
    FoundPlaces: {
      repositoryId: string;
      files: string[];
    };
    /** @description Makes an exact change. The runner starts it with Node in the folder of the repository, and gives it the names of the files on its standard input, one on each line */
    HandedScript: {
      text: string;
      search: components["schemas"]["SearchFor"];
    };
    ScriptOf: {
      repositoryId: string;
      script: components["schemas"]["HandedScript"];
      leftOut: components["schemas"]["LeftOut"][];
    };
    BatchPlaces: {
      repositoryId: string;
      search: components["schemas"]["SearchFor"];
      files: string[];
      shared: string[];
      leftOut: components["schemas"]["LeftOut"][];
    };
    /** @description The same change in many places, and what a job does of it */
    BatchWork: {
      /** @description Every place. This list is the measure for being done */
      places: components["schemas"]["BatchPlaces"][];
      group?: components["schemas"]["TaskGroup"];
      /** @description The only files that this job may change. Left out when it may change any */
      files?: string[];
      /** @description Only for a review. Places that code picked for it to read */
      sample?: components["schemas"]["FoundPlaces"][];
      /** @description The trial, which passed its check */
      example?: components["schemas"]["WrittenTests"];
    };
    /** @description One task of a ticket plan */
    HandedTask: {
      key: string;
      /** @description What it does, in a few plain words */
      title?: string;
      part: components["schemas"]["PartName"];
      repositoryId: string;
      /** @description Files the task may change */
      files: string[];
      /** @description Keys of the tasks that have to be done first */
      dependsOn: string[];
    };
    Finding: {
      text: string;
      /** @description File and line, or the part of a document */
      place?: string;
      howToSee?: string;
      /** @description Does not count without a place and how to see it */
      blocks: boolean;
    };
    /** @description The amounts of a card about a limit that is reached */
    DecisionMoney: {
      /** Format: double */
      limit: number;
      /** Format: double */
      spent: number;
      /** Format: double */
      needed: number;
      /**
       * Format: double
       * @description The limit after a yes, when the person names no other
       */
      proposed: number;
    };
    PassedOn: {
      byId: string;
      toId: string;
      /** Format: date-time */
      at: string;
    };
    CardReminder: {
      personId: string;
      /** Format: date-time */
      at: string;
      /** @description The time has come */
      due?: boolean;
    };
    PassOnCommand: {
      commandId: components["schemas"]["CommandId"];
      decisionId: string;
      /** @description Who should decide */
      personId: string;
    };
    RemindCommand: {
      commandId: components["schemas"]["CommandId"];
      decisionId: string;
      /**
       * Format: date-time
       * @description Not more than 31 days ahead
       */
      at: string;
    };
    DecisionOption: {
      /** @description What decide sends as the answer */
      key: string;
      text: string;
    };
    StartNowCommand: {
      commandId: components["schemas"]["CommandId"];
      decisionId: string;
    };
    /**
     * @description A UUID that the sender makes up, once for each command
     * @example 5f0c1b9e-3c1d-4b57-9d0e-0a4c8f1f2a6b
     */
    CommandId: string;
    StartCommand: {
      commandId: components["schemas"]["CommandId"];
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      until?: components["schemas"]["IdeaUntil"];
    };
    DecideCommand: {
      commandId: components["schemas"]["CommandId"];
      decisionId: string;
      answer: string;
      /** @description Needed when the person decides about their own work */
      note?: string;
      /** @description The versions the person has seen */
      versions: components["schemas"]["DocumentRef"][];
      /** @description The commits the person has seen */
      commits: components["schemas"]["RepositoryCommit"][];
      /**
       * Format: double
       * @description Another limit than the one on the card. Only for a card about a price or a limit, and only from people who see costs
       */
      limit?: number;
      /** @description Which tickets a person tries. Only for the price of an idea */
      tries?: components["schemas"]["TriesChoice"];
    };
    /**
     * @description missed: it does not do what was asked. It goes back to the build.
     *     new_wish: it does, and something else is wanted. The note says so first,
     *     with a check of its own, and then it goes back to the build.
     * @enum {string}
     */
    SentBackWhy: "missed" | "new_wish";
    SendBackCommand: {
      commandId: components["schemas"]["CommandId"];
      decisionId: string;
      /** @description What has to change */
      note: string;
      /** @description Where the work goes on. Left out, the engine chooses */
      stage?: components["schemas"]["StageKey"];
      /** @description Only for Try and accept. Left out, something was missed */
      why?: components["schemas"]["SentBackWhy"];
      /** @description The versions the person has seen */
      versions: components["schemas"]["DocumentRef"][];
      /** @description The commits the person has seen */
      commits: components["schemas"]["RepositoryCommit"][];
    };
    CommentCommand: {
      commandId: components["schemas"]["CommandId"];
      ticketId: string;
      repositoryId: string;
      path: string;
      line: number;
      /** @description The version the line is of */
      commit: string;
      text: string;
    };
    SettleFindingCommand: {
      commandId: components["schemas"]["CommandId"];
      ticketId: string;
      findingId: string;
      /** @enum {string} */
      how: "give" | "dismiss";
      /** @description Why it is fine as it is. Needed to dismiss a finding */
      note?: string;
    };
    ChangeRulesCommand: {
      commandId: components["schemas"]["CommandId"];
      ticketId: string;
      /** @description Each stands for a file and its exact text */
      changeIds: string[];
      /** @description The commits the person has seen */
      commits: components["schemas"]["RepositoryCommit"][];
    };
    CheckConflictCommand: {
      commandId: components["schemas"]["CommandId"];
      ticketId: string;
      decisionId: string;
      /** @description The whole text of each file of the conflict */
      files: components["schemas"]["SettledFile"][];
    };
    SettledFile: {
      path: string;
      text: string;
    };
    /**
     * @description imports: both only added or changed lines that bring something in.
     *     format: at least one side changed nothing but spaces and line breaks.
     *     lockfile: a tool writes this file.
     *     meaning: anything else. A person decides before an agent touches it.
     * @enum {string}
     */
    ConflictKind: "imports" | "format" | "lockfile" | "meaning";
    ConflictFile: {
      path: string;
      kind: components["schemas"]["ConflictKind"];
      /** @description A protected file or one with rules. No agent may change it */
      reserved?: boolean;
      /** @description The file as the ticket has it */
      ticket?: string;
      /** @description The file as main has it */
      main?: string;
      /** @description What Git could join by itself, with conflict marks at the places that it could not */
      merged?: string;
      /** @description Why there are no texts, in plain words. The file can then not be settled by hand here */
      notShown?: string;
      /**
       * Format: date-time
       * @description When main got its last change of the file
       */
      changedAt?: string;
    };
    /** @description What stopped a merge. The runner finds out what kind each file is, from the code alone. No agent has a say in it */
    MergeConflict: {
      repositoryId: string;
      /** @description The commit of main that did not fit */
      main: string;
      files: components["schemas"]["ConflictFile"][];
    };
    /** @description The last check of a result that a person wrote */
    ConflictCheck: {
      /** @enum {string} */
      state: "running" | "passed" | "failed";
      /** @description What was checked */
      files: components["schemas"]["SettledFile"][];
      personId: string;
      /** @description Left out while it runs */
      run?: components["schemas"]["TestRun"];
    };
    TicketConflict: {
      /** @description Left out when nothing waits for a person */
      conflict?: components["schemas"]["MergeConflict"];
      /** @description The open card about it */
      decisionId?: string;
      check?: components["schemas"]["ConflictCheck"];
      /** @description This person may check a result of their own now */
      mayCheck: boolean;
    };
    /** @description Only for a build that brings main into a ticket, because both changed the same place */
    SettleWork: {
      /** @description The files with conflict marks */
      paths: string[];
      /** @description Nobody was asked, because there is nothing to decide. The agent asks as soon as it finds that there is */
      byItself: boolean;
      /** @description What the person who let the agent settle it wants it to know */
      note?: string;
      /** @description Texts that a person settled. The runner puts them in, no agent */
      files?: components["schemas"]["SettledFile"][];
    };
    /** @description Names either a decision, a ticket, a check or a remark */
    TakeBackCommand: {
      commandId: components["schemas"]["CommandId"];
      decisionId?: string;
      ticketId?: string;
      checkId?: string;
      remarkId?: string;
      reason?: string;
    };
    RunChecksCommand: {
      commandId: components["schemas"]["CommandId"];
      ticketId: string;
      /** @description The commits the person has seen */
      commits: components["schemas"]["RepositoryCommit"][];
    };
    CheckByHandCommand: {
      commandId: components["schemas"]["CommandId"];
      checkId: string;
      /** @description What the person did and saw */
      note: string;
      /** @description The commits the person has tried */
      commits: components["schemas"]["RepositoryCommit"][];
    };
    CancelCommand: {
      commandId: components["schemas"]["CommandId"];
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      reason?: string;
    };
    PauseCommand: {
      commandId: components["schemas"]["CommandId"];
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      reason?: string;
    };
    ContinueCommand: {
      commandId: components["schemas"]["CommandId"];
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
    };
    /** @description A heading, a paragraph, an item of a list, a table or a block of code */
    DocumentPart: {
      id: string;
      text: string;
    };
    DocumentReply: {
      personId: string;
      /** Format: date-time */
      at: string;
      text: string;
    };
    DocumentComment: components["schemas"]["Stored"] & {
      documentId: string;
      partId: string;
      /** @description What it is about */
      words: string;
      /** @description The words in front of it, when the same ones are there twice */
      before?: string;
      /** @description The version it was written on */
      version: number;
      personId: string;
      text: string;
      /** @description Not like this. It has to change before a yes. Left out when it is only a comment */
      notRight?: boolean;
      /** @description A client says so. Left out when the person does */
      forClient?: boolean;
      replies: components["schemas"]["DocumentReply"][];
      resolvedById?: string;
      /** Format: date-time */
      resolvedAt?: string;
      /** @description The words are no longer in the text. Worked out when it is read */
      outdated: boolean;
    };
    /** @enum {string} */
    SuggestionKind: "change" | "add" | "remove";
    /**
     * @description outside: the file was changed in the repository, without the app
     * @enum {string}
     */
    SuggestedBy: "person" | "agent" | "outside";
    SuggestedChange: {
      kind: components["schemas"]["SuggestionKind"];
      /** @description The part that changes, or the one that new text comes after. Left out for new text in front of everything */
      partId?: string;
      text?: string;
    };
    Suggestion: components["schemas"]["Stored"] & {
      documentId: string;
      kind: components["schemas"]["SuggestionKind"];
      partId?: string;
      text?: string;
      /** @description The text of the part at that time */
      was?: string;
      why: string;
      suggestedBy: components["schemas"]["SuggestedBy"];
      personId?: string;
      agent?: components["schemas"]["AgentKey"];
      /** @enum {string} */
      state: "open" | "accepted" | "rejected" | "replaced";
      decidedById?: string;
      /** Format: date-time */
      decidedAt?: string;
      rejectedWhy?: string;
      /** @description The part has changed since, so it cannot be accepted. Worked out when it is read */
      outdated: boolean;
    };
    FiledDocument: {
      documentId: string;
      /** @description Address or folder of the repository */
      place: string;
      mainBranch: string;
      /** @description Its path in the repository */
      file: string;
      content: string;
      /** @description The fingerprint of what the app last knew to stand there */
      filed?: string;
      /** @description What it is */
      title: string;
    };
    FiledFile: {
      documentId: string;
      content: string;
    };
    FiledReport: {
      files: components["schemas"]["FiledFile"][];
    };
    CommentOnDocumentCommand: {
      commandId: components["schemas"]["CommandId"];
      documentId: string;
      partId: string;
      words: string;
      before?: string;
      text: string;
      /** @description Not like this. It has to change before a yes */
      notRight?: boolean;
      /** @description A client says so */
      forClient?: boolean;
    };
    AnswerCommentCommand: {
      commandId: components["schemas"]["CommandId"];
      commentId: string;
      text: string;
    };
    PromoteCommand: {
      commandId: components["schemas"]["CommandId"];
      itemKind: components["schemas"]["ItemKind"];
      itemId: string;
      /** @description The strategy that it goes on with. Its work goes into main */
      strategy: string;
    };
    WantCommand: {
      commandId: components["schemas"]["CommandId"];
      ideaId: string;
      wanted: boolean;
    };
    /** @enum {string} */
    OwnDocument: "requirements" | "screen_map" | "split";
    BringDocumentCommand: {
      commandId: components["schemas"]["CommandId"];
      ideaId: string;
      type: components["schemas"]["OwnDocument"];
      content: string;
    };
    DeclineCommand: {
      commandId: components["schemas"]["CommandId"];
      ideaId: string;
      reason: string;
    };
    SendIdeaCommand: {
      commandId: components["schemas"]["CommandId"];
      ideaId: string;
    };
    ReopenCommand: {
      commandId: components["schemas"]["CommandId"];
      ideaId: string;
    };
    ArchiveCommand: {
      commandId: components["schemas"]["CommandId"];
      ideaId: string;
      archived: boolean;
    };
    ResolveCommentCommand: {
      commandId: components["schemas"]["CommandId"];
      commentId: string;
      resolved: boolean;
    };
    SuggestChangeCommand: {
      commandId: components["schemas"]["CommandId"];
      documentId: string;
      changes: components["schemas"]["SuggestedChange"][];
      why?: string;
    };
    AnswerSuggestionCommand: {
      commandId: components["schemas"]["CommandId"];
      suggestionId: string;
      accept: boolean;
      /** @description Why it is rejected, so that it is not suggested again */
      why?: string;
    };
    ChangeDocumentCommand: {
      commandId: components["schemas"]["CommandId"];
      documentId: string;
      /** @description The revision the person started from */
      revision: number;
      content: string;
      /** @description Left out when they stay the same */
      facts?: components["schemas"]["Fact"][];
    };
    HandInCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
      delivery: number;
      versions: components["schemas"]["RuleVersions"];
      /** @description Left out when the job writes only documents, and when a merge or a take back failed and main did not move */
      commit?: string;
      documents: components["schemas"]["HandedDocument"][];
      handover: components["schemas"]["Handover"];
      checks: components["schemas"]["CheckResult"][];
      /** @description One for each model, also for the search helper */
      usage: components["schemas"]["Usage"][];
      /** @description Only for screens. The files that are new or changed */
      drawn?: components["schemas"]["DrawnFile"][];
      /** @description Only for a split */
      tickets?: components["schemas"]["HandedTicket"][];
      /** @description Only for a ticket plan */
      tasks?: components["schemas"]["HandedTask"][];
      /** @description Keys of the own agents that fit this ticket. Only for a ticket plan */
      agents?: string[];
      /** @description Only for a ticket plan, in the place of its tasks. One for each repository */
      batch?: components["schemas"]["PlaceSearch"][];
      /** @description What code found with batch. An agent never writes this */
      places?: components["schemas"]["FoundPlaces"][];
      /** @description Only for the build of an exact change */
      script?: components["schemas"]["HandedScript"];
      /** @description Only for a build of the same change in many places */
      leftOut?: components["schemas"]["LeftOut"][];
      /** @description Only for a review or a second reader */
      findings?: components["schemas"]["Finding"][];
      /** @description What the agent looked for about the app and did not find, each like the title of a page */
      notFound?: string[];
      /** @description Only for requirements */
      screensChange?: boolean;
      /** @description Seen in the files that were touched */
      risks?: components["schemas"]["RiskKind"][];
      /** @description What the runner saw. An agent never writes this */
      testRuns?: components["schemas"]["TestRun"][];
      /** @description Only for the job that writes the tests, and for a build */
      newTests?: components["schemas"]["NewTest"][];
      /** @description Only for a build. Why no new test makes sense. A reviewer has to confirm it */
      noTest?: string;
      /** @description Only for a review of work without a new test */
      noTestConfirmed?: boolean;
      /** @description Only for a build where nothing can be seen, such as a clean-up or more speed. What changed, with the numbers before and after if there are any. Without it, or when a reviewer does not confirm it, a person looks at the result before it goes to main */
      looksTheSame?: string;
      /** @description Only for a review of work where the builder says that nothing can be seen */
      looksTheSameConfirmed?: boolean;
      /** @description Only for a build */
      ruleChanges?: components["schemas"]["RuleChange"][];
      /** @description Only for a merge that did not fit. The runner writes it */
      conflict?: components["schemas"]["MergeConflict"];
      /** @description Only for a build. What came back from a review and is wrong, as the builder sees it */
      contested?: components["schemas"]["Contested"][];
    };
    AskCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
      delivery: number;
      question: string;
      /** @description All that the agent asks in this round. Left out for one plain question */
      questions?: components["schemas"]["AgentQuestion"][];
      /** @description Why the agent cannot go on without an answer */
      reason: string;
      /** @description Set when the agent asks for a permission */
      access?: components["schemas"]["AccessWish"];
    };
    BlockedCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
      delivery: number;
      /** @description What stops the agent */
      reason: string;
      /** @description What was tried before */
      tried: string[];
    };
    /**
     * @description done: it was carried out.
     *     nothing: it was already so. The answer says how it is.
     *     later: it is carried out when the running merge has ended.
     * @enum {string}
     */
    Effect: "done" | "nothing" | "later";
    CommandAnswer: {
      commandId: components["schemas"]["CommandId"];
      effect: components["schemas"]["Effect"];
      /**
       * Format: int64
       * @description Number of the last event the command wrote
       */
      lastEvent?: number;
      object: components["schemas"]["ObjectKind"];
      /** @description What the command was about, or the card it opened */
      id: string;
      revision: number;
      /** @description The card, for decide, send back, ask and blocked. It shows who was first */
      decision?: components["schemas"]["Decision"];
      /** @description Decisions that are no longer valid */
      voidedDecisionIds: string[];
      /** @description The work was taken, but is held, because a document changed */
      outOfDate?: boolean;
    };
    IdeaNew: {
      /** @description Sent again with the same commandId, no second idea is made and the first one is the answer */
      commandId?: components["schemas"]["CommandId"];
      appId: string;
      title: string;
      problem?: string;
      whoFor?: string;
      horizon?: components["schemas"]["Horizon"];
      goal?: string;
      path?: components["schemas"]["IdeaPath"];
      /** @description Needed for a clear change */
      note?: components["schemas"]["NoteText"];
      screensChange?: boolean;
      /** @description Files that were kept for the person. The idea takes them */
      attachmentIds?: string[];
      /** @description Sends it on at once, as the command send_idea does. Left out, it stays a draft that only its owner sees */
      begin?: boolean;
    };
    TicketNew: {
      /** @description Sent again with the same commandId, no second ticket is made and the first one is the answer */
      commandId?: components["schemas"]["CommandId"];
      appId: string;
      ideaId?: string;
      title: string;
      kind: components["schemas"]["TicketKind"];
      path?: components["schemas"]["TicketPath"];
      /** @description Needed for a quick fix and an exact change */
      note?: components["schemas"]["NoteText"];
      /** @description The repositories it changes. A quick fix has one. Left out, it is the only repository of the app */
      repositoryIds?: string[];
      howBad?: components["schemas"]["HowBad"];
      /** @description Only for people who may change releases */
      releaseId?: string;
      /** @description Files that the person kept for this ticket */
      attachmentIds?: string[];
      /** @description The ticket in main that this bug came from */
      cameFromId?: string;
      /** @description Starts it at once. When the person may not start work, whoever decides about new bugs gets a card */
      begin?: boolean;
    };
    /** @enum {string} */
    ReleaseStep: "go_on" | "reopen" | "released" | "cancel";
    ReleaseStepCommand: {
      commandId: components["schemas"]["CommandId"];
      releaseId: string;
      step: components["schemas"]["ReleaseStep"];
      reason?: string;
    };
    /** @enum {string} */
    GoLiveKey:
      | "hosting"
      | "handing_out"
      | "address"
      | "live_keys"
      | "backups"
      | "monitoring"
      | "legal"
      | "on_call"
      | "payment"
      | "email";
    /** @enum {string} */
    GoLiveState: "open" | "done" | "not_needed";
    GoLiveMark: {
      key: components["schemas"]["GoLiveKey"];
      state: components["schemas"]["GoLiveState"];
      byId: string;
      /** Format: date-time */
      at: string;
      /** @description The names of the settings that there were then */
      settings: string[];
      /** @description Who is on call */
      personId?: string;
    };
    GoLiveStep: {
      key: components["schemas"]["GoLiveKey"];
      title: string;
      why: string;
      /** @description What to do, one thing after the other */
      how: string[];
      /** @description Names of the settings it is about, never their values */
      settings: string[];
      state: components["schemas"]["GoLiveState"];
      /** @description Settings that are new since it was done. It is open again */
      addedSince?: string[];
      /** @description Who is on call */
      personId?: string;
      byId?: string;
      /** Format: date-time */
      at?: string;
    };
    GoLive: {
      steps: components["schemas"]["GoLiveStep"][];
    };
    MarkTodoCommand: {
      commandId: components["schemas"]["CommandId"];
      releaseId: string;
      key: components["schemas"]["GoLiveKey"];
      answer: components["schemas"]["GoLiveState"];
      /** @description Only for "on_call" */
      personId?: string;
    };
    MergeOrderCommand: {
      commandId: components["schemas"]["CommandId"];
      appId: string;
      ticketIds: string[];
    };
    /** @enum {string} */
    MergeEntryState: "merging" | "waiting" | "failed";
    MergeEntry: {
      ticketId: string;
      state: components["schemas"]["MergeEntryState"];
      /** @description It is taken out of main, not brought in */
      takeBack: boolean;
      /** @description What did not work, or what it waits for */
      why?: string;
      /** @description Only a part of it is in main, so nothing else is merged before that is settled */
      stops: boolean;
    };
    MergeQueue: {
      entries: components["schemas"]["MergeEntry"][];
    };
    /** @description One change, in words that follow the name of the person */
    HistoryLine: {
      /** Format: date-time */
      at: string;
      /** @description Left out when the app did it by itself */
      personId?: string;
      text: string;
    };
    ReleaseNew: {
      /** @description Sent again with the same commandId, no second release is made and the first one is the answer */
      commandId?: components["schemas"]["CommandId"];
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
      /**
       * Format: double
       * @description Only for people who may decide about the budget
       */
      limit?: number;
    };
    ReleaseChange: {
      revision: number;
      ownerId?: string;
      name?: string;
      /** @example 2026-03-09 */
      date?: string;
      /** @description New words of a person for lines of the release note */
      noteTexts?: components["schemas"]["NoteLineText"][];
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
      | "cost_line"
      | "stage_run"
      | "attachment"
      | "repository"
      | "agreement"
      | "job"
      | "document_comment"
      | "screen_comment"
      | "drawing"
      | "suggestion"
      | "page_comment"
      | "knowledge_folder"
      | "knowledge_gap";
    /** @enum {string} */
    ActorKind: "person" | "agent" | "engine";
    Actor: {
      kind: components["schemas"]["ActorKind"];
      /** @description The person or the agent. Left out for the engine */
      id?: string;
    };
    BrokeOffCommand: {
      commandId: components["schemas"]["CommandId"];
      jobId: string;
      delivery: number;
      why: components["schemas"]["BreakReason"];
      /** @description What happened, in plain words */
      reason: string;
      /** @description What this delivery used until then */
      usage: components["schemas"]["Usage"][];
      /** @description For the agent that goes on */
      handover?: string;
    };
    /** @enum {string} */
    CommandName:
      | "start"
      | "decide"
      | "send_back"
      | "take_back"
      | "run_checks"
      | "check_by_hand"
      | "comment"
      | "settle_finding"
      | "change_rules"
      | "check_conflict"
      | "start_now"
      | "pass_on"
      | "remind"
      | "cancel"
      | "pause"
      | "continue"
      | "pause_all"
      | "continue_all"
      | "hand_off"
      | "take_over"
      | "test_by_hand"
      | "hand_back"
      | "ask_owner"
      | "change_document"
      | "comment_on_document"
      | "answer_comment"
      | "want"
      | "decline"
      | "reopen"
      | "promote"
      | "release_step"
      | "merge_order"
      | "mark_todo"
      | "word_note"
      | "archive"
      | "bring_document"
      | "send_idea"
      | "resolve_comment"
      | "suggest_change"
      | "answer_suggestion"
      | "comment_on_screen"
      | "change_screen_comment"
      | "request_screen_change"
      | "ask_designer"
      | "change_screen_text"
      | "undo_drawing"
      | "hand_in"
      | "ask"
      | "blocked"
      | "broke_off";
    /**
     * @description The command that led to the event. Besides the commands:
     *     create: a new object was written.
     *     change: fields were changed.
     *     take_job: a runner took a job.
     *     by_hand: the computer of a person said how their work on a job is.
     *     next_step: the engine went on by itself.
     * @enum {string}
     */
    EventCommand:
      | "start"
      | "decide"
      | "send_back"
      | "take_back"
      | "run_checks"
      | "check_by_hand"
      | "comment"
      | "settle_finding"
      | "change_rules"
      | "check_conflict"
      | "start_now"
      | "pass_on"
      | "remind"
      | "cancel"
      | "pause"
      | "continue"
      | "pause_all"
      | "continue_all"
      | "hand_off"
      | "take_over"
      | "test_by_hand"
      | "hand_back"
      | "ask_owner"
      | "change_document"
      | "comment_on_document"
      | "answer_comment"
      | "want"
      | "decline"
      | "reopen"
      | "promote"
      | "release_step"
      | "merge_order"
      | "mark_todo"
      | "word_note"
      | "archive"
      | "bring_document"
      | "send_idea"
      | "resolve_comment"
      | "suggest_change"
      | "answer_suggestion"
      | "comment_on_screen"
      | "change_screen_comment"
      | "request_screen_change"
      | "ask_designer"
      | "change_screen_text"
      | "undo_drawing"
      | "hand_in"
      | "ask"
      | "blocked"
      | "broke_off"
      | "create"
      | "change"
      | "take_job"
      | "by_hand"
      | "next_step";
    /** @description One change of one object. An event is never changed or removed. A command that changes several objects writes one event for each */
    Event: {
      /** Format: int64 */
      number: number;
      /** Format: date-time */
      at: string;
      actor: components["schemas"]["Actor"];
      command: components["schemas"]["EventCommand"];
      object: components["schemas"]["ObjectKind"];
      id: string;
      /** @description The revision of the object after the change */
      revision: number;
      /** @description What it was before, in short. Never an amount of money */
      before?: string;
      /** @description What it is now, in short. Never an amount of money */
      after?: string;
      note?: string;
      standingInForId?: string;
      /** @description The settings that a person changed. Only the activity shows them, so the list of events and the live events leave them out */
      settings?: components["schemas"]["SettingChange"][];
    };
    /** @enum {string} */
    SettingKey:
      | "organisation_name"
      | "organisation_short_name"
      | "organisation_owner"
      | "time_zone"
      | "work_days"
      | "currency"
      | "signed_in_days"
      | "log_time"
      | "docs_place"
      | "storage"
      | "sign_in_code"
      | "app_name"
      | "app_key"
      | "docs_repository"
      | "app_strategy"
      | "archived"
      | "month_limit"
      | "default_strategy"
      | "strategy"
      | "providers"
      | "access"
      | "decision_rule"
      | "tool_rules"
      | "models"
      | "agent"
      | "skill"
      | "person_role"
      | "person_status"
      | "person_apps"
      | "stand_in";
    SettingChange: {
      setting: components["schemas"]["SettingKey"];
      /** @description strategy: its key. providers: the field of the rules. access: the feature and the role, as "costs/qa". decision_rule: the kind. tool_rules: internet, protectedFiles, toolsOff, or the list of commands, run, ask or never. models: the size. agent: size, effort, skills, tools, off or instructions. skill: name, when, text, off, added or deleted, and for one that is built in its key */
      part?: string;
      /** @description Left out when it did not exist */
      before?: unknown;
      /** @description Left out when it does not exist any more */
      after?: unknown;
    };
    /**
     * @description agents: what agents and skills are told, and their models
     * @enum {string}
     */
    ActivityKind: "decisions" | "settings" | "agents" | "people";
    ActivityDecision: {
      kind: components["schemas"]["DecisionKind"];
      /** @enum {string} */
      did: "decide" | "send_back" | "take_back";
      question: string;
      item?: components["schemas"]["InboxItem"];
    };
    ActivityEntry: {
      /**
       * Format: int64
       * @description Of the event
       */
      number: number;
      /** Format: date-time */
      at: string;
      kind: components["schemas"]["ActivityKind"];
      personId: string;
      /** @description Left out for the organisation */
      appId?: string;
      /** @description Which of the settings that were changed at once */
      change?: number;
      setting?: components["schemas"]["SettingChange"];
      /** @description The names of strategies and repositories in the setting, by key */
      names?: {
        [key: string]: string;
      };
      /** @description Who may edit all of these can restore the setting. Costs only have to be seen. Left out when it cannot be restored */
      needs?: components["schemas"]["Feature"][];
      /** @description The setting already is what it was before */
      current?: boolean;
      /** @description The name of the agent it is about */
      agent?: string;
      /** @description The name of the skill it is about */
      skill?: string;
      decision?: components["schemas"]["ActivityDecision"];
      invited?: components["schemas"]["PersonShort"];
      /** @description The person whose role, status, apps or stand-in changed */
      about?: components["schemas"]["PersonShort"];
      note?: string;
      standingInForId?: string;
    };
    ActivityList: {
      entries: components["schemas"]["ActivityEntry"][];
      /**
       * Format: int64
       * @description Ask for entries before this number for more. Left out at the end
       */
      next?: number;
    };
    RestoreSetting: {
      change: number;
    };
    EventList: {
      events: components["schemas"]["Event"][];
      /**
       * Format: int64
       * @description Go on from here. Events about something that the person may not see are left out, also at the end
       */
      last: number;
      /** Format: int64 */
      latest: number;
    };
    /**
     * @description wrong_step: the work is not at a point where this is possible.
     *     conflict: somebody else saved first.
     *     out_of_date: the versions are not those of the card.
     *     old_delivery: a newer delivery of the job has started.
     *     runner_out_of_date: the runner has other rules than the server.
     *     link_over: a sign-in link does not work any more. A new one does.
     *     code_over: a code of the server itself does not work.
     *     move_over: the other side does not know this move any more. It is empty.
     *     moved: the data is being moved or was moved. Here it can only be read.
     * @enum {string}
     */
    ErrorCode:
      | "not_signed_in"
      | "not_allowed"
      | "not_found"
      | "invalid"
      | "wrong_step"
      | "conflict"
      | "out_of_date"
      | "old_delivery"
      | "runner_out_of_date"
      | "link_over"
      | "code_over"
      | "move_over"
      | "moved"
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
    /** @description The level of each role for one feature. The Owner has none, because the Owner may always do everything */
    AccessRow: {
      [key: string]: components["schemas"]["Level"];
    };
    /** @description The rows by the key of the feature */
    AccessTable: {
      [key: string]: components["schemas"]["AccessRow"];
    };
    AccessChanges: {
      changes: components["schemas"]["AccessChange"][];
    };
    AccessChange: {
      feature: components["schemas"]["Feature"];
      role: components["schemas"]["Role"];
      level: components["schemas"]["Level"];
    };
    Me: {
      person: components["schemas"]["Person"];
      /** @description Nobody else has joined. Then every question is answered with yes, and all that is about a team is hidden */
      alone: boolean;
      access: components["schemas"]["AccessTable"];
      /** @description Left out before Setup */
      organisation?: {
        id: string;
        name: string;
        shortName: string;
        money?: components["schemas"]["ShownMoney"];
        /** @description The data was moved to the team server at this address, or is being moved. Here it can only be read */
        movedTo?: string;
      };
    };
    /** @enum {string} */
    WorkDay:
      | "monday"
      | "tuesday"
      | "wednesday"
      | "thursday"
      | "friday"
      | "saturday"
      | "sunday";
    /** @enum {string} */
    Currency: "USD" | "INR" | "EUR";
    /**
     * @description How long run logs are kept
     * @enum {string}
     */
    LogTime: "30 days" | "90 days" | "1 year";
    /** @description Left out when amounts are shown in dollars */
    ShownMoney: {
      currency: components["schemas"]["Currency"];
      /** Format: double */
      perDollar: number;
      /** @description Of the rate */
      day: string;
    };
    DocsRepository: {
      address: string;
      mainBranch: string;
    };
    Offer: {
      personId: string;
      byId: string;
      /** Format: date-time */
      at: string;
    };
    General: {
      revision: number;
      name: string;
      shortName: string;
      ownerIds: string[];
      offer?: components["schemas"]["Offer"];
      timeZone: string;
      workDays: components["schemas"]["WorkDay"][];
      currency: components["schemas"]["Currency"];
      /** @description Left out for dollars, and when no rate is known yet */
      money?: components["schemas"]["ShownMoney"];
      signedInDays: number;
      logTime: components["schemas"]["LogTime"];
      docsRepository?: components["schemas"]["DocsRepository"];
      /** @enum {string} */
      storage: "local" | "team_server";
      ways: components["schemas"]["SignInWays"];
      repositories: components["schemas"]["HostedRepository"][];
    };
    HostedRepository: {
      id: string;
      name: string;
      app: string;
      /** @description GitHub, GitLab, Bitbucket or the name of another host. Left out for a folder on a computer */
      host?: string;
    };
    OrganisationChange: {
      revision: number;
      name?: string;
      shortName?: string;
      timeZone?: string;
      workDays?: components["schemas"]["WorkDay"][];
      currency?: components["schemas"]["Currency"];
      /** @enum {integer} */
      signedInDays?: 7 | 30 | 90;
      logTime?: components["schemas"]["LogTime"];
      docsRepository?: components["schemas"]["DocsRepository"];
      /** @description Each app keeps its documents in one of its repositories */
      docsInApps?: boolean;
    };
    OrganisationDeletion: {
      name: string;
    };
    OwnerOffer: {
      personId: string;
    };
    OwnerAnswer: {
      accepts: boolean;
    };
    /**
     * @description stopping: agents finish. sign_in: everything is there and was compared, and the Owner proves that they can sign in. finishing: the other side was asked to take over and has not answered yet. moved: the other side has the data
     * @enum {string}
     */
    MoveStep:
      | "none"
      | "stopping"
      | "copying"
      | "sign_in"
      | "ready"
      | "finishing"
      | "moved";
    Move: {
      step: components["schemas"]["MoveStep"];
      /** @description From the team server to this computer */
      back: boolean;
      /** @description Of the team server */
      address?: string;
      /** @description With which the Owner signs in */
      email?: string;
      ways?: components["schemas"]["SignInWays"];
      /** @description Why the last move broke off, or what it waits for */
      problem?: string;
      oldData?: components["schemas"]["OldData"];
    };
    /** @description What stayed on this computer. It is not in use any more */
    OldData: {
      folder: string;
      /** @description The files and folders in it that can be deleted */
      names: string[];
    };
    MoveStart: {
      address: string;
      code: string;
      email: string;
    };
    MoveSignIn: {
      way: components["schemas"]["SignInWay"];
    };
    MovePage: {
      /** @description To open in the browser */
      page?: string;
    };
    MoveLink: {
      link: string;
    };
    ArrivalStart: {
      code: string;
      /** @description The move paused the agents, so they go on after it */
      paused: boolean;
    };
    ArrivalStarted: {
      token: string;
      ways: components["schemas"]["SignInWays"];
    };
    ArrivalNow: {
      /** @description The other side has the data. This cannot be undone here */
      done: boolean;
    };
    DepartureStarted: {
      token: string;
      /** @description The Owner who moves */
      personId: string;
      /** @description The move paused the agents, so they go on after it */
      paused: boolean;
      files: string[];
    };
    /** @description How many entries of each kind there are, and their fingerprint */
    CopySums: {
      [key: string]: {
        count: number;
        hash: string;
      };
    };
    SignInCode: {
      code: string;
      computer: string;
    };
    OrganisationSetup: {
      name: string;
      /**
       * @description What the person mostly does. It is not a role
       * @enum {string}
       */
      mostly?: "product" | "design" | "developer" | "qa" | "lead" | "admin";
      /** @description Of a new organisation, such as Europe/Berlin */
      timeZone?: string;
    };
    /** @enum {string} */
    ToolCheckState:
      | "checking"
      | "works"
      | "not_installed"
      | "needs_sign_in"
      | "failed";
    ConnectCode: {
      /** @description A folder on this computer, or the address of a repository */
      from: string;
      /** @description Looks at the repositories of this app instead. Then from is only a name */
      appId?: string;
    };
    /** @enum {string} */
    ConnectionState:
      | "looking"
      | "found"
      | "changing"
      | "starting"
      | "started"
      | "failed";
    /** @description Code that a person wants to work on, before it belongs to an app */
    Connection: {
      id: string;
      from: string;
      state: components["schemas"]["ConnectionState"];
      /** @description Why it failed */
      reason?: string;
      repositories: components["schemas"]["FoundRepository"][];
      start?: components["schemas"]["StartReport"];
      /** @description The branch that holds what was not saved in Git */
      saved?: string;
      /** @description Which repository calls which */
      calls?: components["schemas"]["FoundCall"][];
      /** @description The app that was made for a new product */
      appId?: string;
    };
    /** @description One repository needs another. Code read it from the files, no model did */
    FoundCall: {
      /** @description Key of the one that calls */
      caller: string;
      /** @description Key of the one that is called */
      called: string;
      kind: components["schemas"]["AgreementKind"];
      /** @description Where it is described, in the one that is called */
      file: string;
      /** @description The messages, services or tables it is about */
      names: string[];
    };
    /** @description What code read in one folder. No model saw it */
    FoundRepository: {
      /** @description Its name in this connection */
      key: string;
      name: string;
      place: string;
      /**
       * @description None without Git, empty without a commit
       * @enum {string}
       */
      git: "ready" | "none" | "empty";
      /** @description Changed and new files that are not saved in Git */
      unsaved: number;
      mainBranch?: string;
      /** @description The last commit of main */
      commit?: string;
      /** Format: date-time */
      changedAt?: string;
      languages: string[];
      protectedFiles: string[];
      hasTests: boolean;
      /** @description It has an AGENTS.md. Nobody writes over it */
      hasRules: boolean;
      /** @description What an AGENTS.md could say, when there is none */
      rules?: string;
      run: components["schemas"]["FoundRun"];
      missing: components["schemas"]["MissingTool"][];
      /** @description The app that has this repository already */
      belongsTo?: string;
    };
    /** @description How one repository runs, as code read it or a person corrected it. {port} stands for the port it is given */
    FoundRun: {
      kind: components["schemas"]["RunKind"];
      install?: string;
      build?: string;
      test?: string;
      start?: string;
      address?: string;
      readyWhen?: string;
      /** @description Names of the settings it needs, never their values */
      settings: string[];
      database?: components["schemas"]["RunDatabase"];
    };
    /** @description The tool of a language that is not on this computer */
    MissingTool: {
      name: string;
      /** @description How to install it. The app never runs it */
      command?: string;
    };
    ConnectionStep: {
      /** @enum {string} */
      do: "look" | "begin_git" | "save_changes" | "start" | "stop";
      /** @description The repository, for begin_git and save_changes */
      key?: string;
      /** @description For start, those that belong to the app, in their order */
      run?: components["schemas"]["ChosenRepository"][];
    };
    ChosenRepository: {
      key: string;
      run: components["schemas"]["FoundRun"];
    };
    ConnectionWork: {
      id: string;
      from: string;
      /** @enum {string} */
      do:
        | "look"
        | "begin_git"
        | "save_changes"
        | "start"
        | "stop"
        | "add_rules"
        | "make_product";
      /** @description What the step is about, with what a person corrected */
      repositories: components["schemas"]["FoundRepository"][];
      /** @description Only for make_product */
      product?: components["schemas"]["ProductToMake"];
    };
    ProductToMake: {
      name: string;
      /** @description What it is */
      about: string;
      starter: boolean;
      needs: string[];
    };
    /** @description One of them. Only what is new */
    ConnectionReport: {
      found?: components["schemas"]["FoundRepository"][];
      /** @description Comes with found, and takes the place of the last ones */
      calls?: components["schemas"]["FoundCall"][];
      start?: components["schemas"]["StartReport"];
      saved?: string;
      problem?: string;
    };
    /** @description How unchanged main started */
    StartReport: {
      /** @description False while it still installs, starts or tests */
      done: boolean;
      /** @description What happens now */
      doing?: string;
      /** @description Where the person can look at it while it runs */
      address?: string;
      /** @description Why nothing was started */
      testsOnly?: string;
      parts: components["schemas"]["StartedPart"][];
    };
    StartedPart: {
      key: string;
      /** @enum {string} */
      went: "waiting" | "started" | "ran" | "not_started" | "failed";
      problem?: string;
      /** @description The end of its log */
      lines?: string[];
      tests?: components["schemas"]["MainTests"];
    };
    /** @description The tests of unchanged main */
    MainTests: {
      /** @enum {string} */
      outcome: "passed" | "failed" | "did_not_run";
      passed?: number;
      /** @description Names of those that fail already */
      failed: string[];
      lines?: string[];
    };
    NewApp: {
      name: string;
      key: components["schemas"]["AppKey"];
      strategy: string;
      connectionId: string;
      /** @description In the order they start */
      repositories: components["schemas"]["ChosenRepository"][];
      /** @description The repositories that get the AGENTS.md that was shown */
      addRules?: string[];
      /** @description Writes a first ticket for a small basic set of tests */
      addTests?: boolean;
      /** @description Those that were found and that the person confirmed */
      calls?: components["schemas"]["FoundCall"][];
      /** @description Who works in it. One of them can sign Plan and price. Left out, it is the person who makes it */
      peopleIds?: string[];
    };
    ToolsReport: {
      tools: components["schemas"]["ToolHere"][];
      /** @description The repositories that this person cannot open with their own Git access. Left out when nobody looked */
      unreachable?: string[];
    };
    FirstWork: {
      /** @description Nobody has said yes yet, so no agent begins */
      needed: boolean;
      /** @description Why nothing could work now */
      waits?: string;
      work: components["schemas"]["WorkOfSize"][];
      /** @description What one quick fix will probably cost. Left out for people who may not see costs */
      quickFix?: components["schemas"]["PriceRange"];
      /** @description Only for a new product. What the ticket that builds the base will probably cost */
      basePrice?: components["schemas"]["PriceRange"];
      /** @description One of the models has no known price */
      priceNotKnown?: boolean;
      /** @description What could be chosen instead */
      tools: components["schemas"]["ToolModels"][];
    };
    WorkOfSize: {
      size: components["schemas"]["ModelSize"];
      provider: string;
      model: string;
      priceKnown: boolean;
    };
    ToolModels: {
      provider: string;
      models: string[];
      /** @description Another tool that also reads the hardest work when this one writes it. Left out when there is none */
      reader?: components["schemas"]["WorkOfSize"];
    };
    AgreeFirstWork: {
      models: components["schemas"]["ModelChoices"];
      /** @description The other tool that the person saw reading the hardest work */
      reader?: components["schemas"]["ModelChoice"];
    };
    /** @description What is known of one coding tool on the computer of a person */
    ToolCheck: {
      tool: string;
      state: components["schemas"]["ToolCheckState"];
      version?: string;
      /** @description The names of its models, when it works */
      models?: string[];
      /** @description What the person runs in a terminal, one after the other: to install it, to sign in, or to allow the closed space. The app never runs them */
      commands?: string[];
      /** @description Why it failed */
      reason?: string;
      /** @description What the command of a failure is for */
      why?: string;
    };
    ToolChecks: {
      tools: components["schemas"]["ToolCheck"][];
    };
    CheckTools: {
      /** @description Left out for all */
      tools?: string[];
    };
    ToolsToCheck: {
      tools: string[];
    };
    ToolCheckResult: {
      /** @enum {string} */
      found: "works" | "not_installed" | "needs_sign_in" | "failed";
      version?: string;
      models?: string[];
      commands?: string[];
      reason?: string;
      why?: string;
    };
    /**
     * @description chat: only for the person whose chat it is. person: kept by the person who added it, for a text that is not sent yet. Nobody else sees it
     * @enum {string}
     */
    AttachedTo: "idea" | "ticket" | "release" | "chat" | "person";
    Attachment: {
      id: string;
      itemKind: components["schemas"]["AttachedTo"];
      itemId: string;
      /** @description Who added it */
      personId: string;
      /**
       * @description item: an idea, a ticket or a release of this organisation
       * @enum {string}
       */
      kind: "file" | "link" | "item";
      /** @description The name of the file, the web address, or the number of the item */
      name: string;
      /** @description Of a link, always with http or https */
      address?: string;
      target?: {
        kind: components["schemas"]["ObjectKind"];
        id: string;
      };
      /**
       * Format: int64
       * @description Of a file, in bytes
       */
      size?: number;
      /** @description SHA-256 of the file */
      fingerprint?: string;
      /** @description May the agent read it. Otherwise no runner hears of it */
      forAgent: boolean;
      removed: boolean;
      /** @description Where the server keeps the file. No answer holds it */
      content?: string;
      /** @description Goes up by one with each save */
      revision: number;
      /** Format: date-time */
      createdAt: string;
      /** Format: date-time */
      updatedAt: string;
    };
    NewLink: {
      itemKind: components["schemas"]["AttachedTo"];
      itemId: string;
      /** @description Example: figma.com/file/… or PAY-131 */
      link: string;
      forAgent: boolean;
    };
    AttachmentChange: {
      forAgent?: boolean;
      itemKind?: components["schemas"]["AttachedTo"];
      itemId?: string;
    };
    Counts: {
      /** @description Open decisions that wait for this person */
      decisions: number;
      /** @description Agents that work on the computers of this person now */
      agents: number;
      /** @description The same decisions for each app, by its id */
      decisionsByApp: {
        [key: string]: number;
      };
    };
    SinceLastVisit: {
      /** @description Tickets that came into main, and ideas that are done */
      done: number;
      /**
       * Format: double
       * @description What the work cost. Left out for people who may not see costs
       */
      usd?: number;
      /** @description A part of the work has no known price */
      notKnown?: boolean;
    };
    /** @description What a card or a piece of news is about, in short */
    InboxItem: {
      kind: components["schemas"]["ObjectKind"];
      id: string;
      number?: string;
      title: string;
      /** @description As in the object itself */
      state?: string;
      appId?: string;
      ownerId?: string;
    };
    InboxCard: {
      decision: components["schemas"]["Decision"];
      item: components["schemas"]["InboxItem"];
      /** Format: date-time */
      openedAt: string;
      /** @description The people whose answer is still missing. Of several people in one role, one is enough. Empty when the card is answered */
      waitsForIds: string[];
    };
    InboxNews: {
      /**
       * @description Agents work on the item now, a ticket is in main since the last 26 hours, or an idea is done since then. asked: somebody wants to know if the reader still works on a run. declined: an idea of the reader is not going ahead, since the last 26 hours. wrote: somebody wrote to the reader about their idea, since the last 26 hours. handed: somebody gave a comment on a screen to the reader, until it is resolved. sign_in: somebody asks the reader to sign in to a coding tool, whose key is the id of the item, until they are connected. app_agreed, app_declined: what became of the app that the reader asked for, since the last 26 hours. agent_asked: somebody made an agent and wants it to be added. costs_asked: somebody asks the reader, who sets the permissions, to show them the costs, for a week. page_asked: somebody asks the reader to write a page in Knowledge, until there is one. page_comment: somebody wrote below a page of the reader, since the last 26 hours. usage: a plan of the reader nears its limit. signed_out: a sign-in of the reader to a coding tool has run out. The key of the tool is the id of the item of both. invite_declined: somebody whom the reader invited said no. stands_in: the reader decides for somebody who is away, until the day in why. took_over: the reader has what somebody held who left, since the last 26 hours. owner_offered: the reader is asked to become the Owner
       * @enum {string}
       */
      kind:
        | "working"
        | "merged"
        | "finished"
        | "asked"
        | "declined"
        | "wrote"
        | "handed"
        | "sign_in"
        | "app_agreed"
        | "app_declined"
        | "agent_asked"
        | "costs_asked"
        | "page_asked"
        | "page_comment"
        | "usage"
        | "signed_out"
        | "invite_declined"
        | "stands_in"
        | "took_over"
        | "owner_offered";
      item: components["schemas"]["InboxItem"];
      /** @description Of agent_asked */
      appId?: string;
      /**
       * Format: date-time
       * @description When it began, or happened
       */
      at: string;
      /** @description Of working */
      stage?: components["schemas"]["StageKey"];
      /** @description Of working, how many copies are at it */
      agents?: number;
      /** @description Of asked, the name of who asks */
      asks?: string;
      /** @description Of declined, wrote, handed, sign_in and those about an app, the name of who said it */
      by?: string;
      /**
       * Format: double
       * @description Of usage, the part of the plan that is used
       */
      used?: number;
      /** @description Of declined the reason, of wrote the message, of usage the name of the period */
      why?: string;
      /** @description Of asked, the run */
      jobId?: string;
      /** @description Of asked, whether the reader works on it themselves */
      byHand?: boolean;
    };
    Inbox: {
      cards: components["schemas"]["InboxCard"][];
      news: components["schemas"]["InboxNews"][];
    };
    FirstSteps: {
      /** @description Somebody else made the organisation */
      joined: boolean;
      /** @description The coding tools of the person that can work */
      tools: string[];
      /** @description Somebody has said what to build or change */
      begun: boolean;
      /** @description Somebody said yes to a brief, or to a result */
      approved: boolean;
      /** @description How many more people joined or are invited */
      others: number;
      /** @description The person has taken a decision */
      decided: boolean;
    };
    /** @description One coding tool, with the sign-in of the person who asks */
    UsageOfTool: {
      provider: string;
      /** @description As of the last job of the person. Left out before the first */
      ready?: boolean;
      /** @description Its plan takes no more work at the moment */
      usedUp?: boolean;
      /** @description The tool that gets the work when its plan is used up */
      next?: string;
      /** @description The periods that the tool itself named last. Empty when it named none. One whose end has passed is left out */
      windows: components["schemas"]["PlanWindow"][];
      /**
       * Format: date-time
       * @description When the tool named them
       */
      seenAt?: string;
      today: components["schemas"]["CostSum"];
    };
    UsagePanel: {
      /**
       * Format: double
       * @description The share of a period that warns
       */
      warnAt: number;
      tools: components["schemas"]["UsageOfTool"][];
      /** @description The stages that agents work on, on the computers of the person now */
      agents: components["schemas"]["StageKey"][];
      /** @description Of the person, over all tools */
      today: components["schemas"]["CostSum"];
      /** @description Of the app, or of all apps, and of everybody who works in it */
      month: {
        sum: components["schemas"]["CostSum"];
        /**
         * Format: double
         * @description Left out without one, and for people who may not see costs
         */
        limit?: number;
        /** @description The limit is reached. Everybody may know this */
        over: boolean;
      };
    };
    PersonShort: {
      id: string;
      name: string;
      roles: components["schemas"]["Role"][];
      /** @enum {string} */
      status: "active" | "invited" | "deactivated";
    };
    /**
     * @description Owners and admins are named later, by a person who joined
     * @enum {string}
     */
    InviteRole: "product" | "design" | "developer" | "qa" | "lead";
    Invite: {
      email: string;
      role: components["schemas"]["InviteRole"];
      /** @description Left out for all apps */
      appIds?: string[];
    };
    InvitePeople: {
      invites: components["schemas"]["Invite"][];
    };
    /** @enum {string} */
    SignInWay: "github" | "company" | "email";
    SignInWays: {
      ways: components["schemas"]["SignInWay"][];
      /** @description How long a computer stays signed in after its last use */
      days: number;
      company?: components["schemas"]["CompanySignIn"];
    };
    CompanySignIn: {
      /** @description What the account is called */
      name: string;
      /** @description Addresses at these sign in there and in no other way */
      domains: string[];
    };
    /** @description Who can decide too while a person is away. It ends when the day begins on which they are back, in the time zone of the organisation */
    StandIn: {
      personId: string;
      backOn: components["schemas"]["Day"];
      /** Format: date-time */
      at: string;
    };
    StandInChange: {
      personId: string;
      backOn: components["schemas"]["Day"];
    };
    /** @example 2026-03-09 */
    Day: string;
    TookOver: {
      personId: string;
      /** Format: date-time */
      at: string;
    };
    PersonChange: {
      role?: components["schemas"]["Role"];
      appIds?: string[];
    };
    Deactivation: {
      /** @description Who takes over */
      personId: string;
    };
    HandedOver: {
      /** @description The names of those who got what the chosen person may not own */
      others: string[];
    };
    PersonRow: {
      id: string;
      name: string;
      email: string;
      roles: components["schemas"]["Role"][];
      /** @enum {string} */
      status: "active" | "invited" | "deactivated";
      appIds: string[];
      /**
       * Format: date-time
       * @description When they last used the app, about to the minute
       */
      activeAt?: string;
      /** Format: date-time */
      invitedAt?: string;
      /** Format: date-time */
      declinedAt?: string;
      standIn?: components["schemas"]["StandIn"];
      tools: components["schemas"]["ToolConnection"][];
    };
    PeopleList: {
      people: components["schemas"]["PersonRow"][];
      /** @description Whether this server sends invitations by email */
      sendsEmail: boolean;
    };
    HeldItem: {
      id: string;
      title: string;
    };
    PersonHolds: {
      decisions: components["schemas"]["HeldItem"][];
      ideas: components["schemas"]["HeldItem"][];
      tickets: components["schemas"]["HeldItem"][];
      releases: components["schemas"]["HeldItem"][];
      /** @description In Knowledge */
      pages: number;
      /** @description That work on their computers now */
      agents: number;
      /** @description Who could take it over, the most fitting first */
      successors: string[];
      /** @description Who sees enough to decide for them, the most fitting first */
      standIns: string[];
    };
    /** @description Who invited a person. It stays after the answer */
    InvitedBy: {
      personId: string;
      /** Format: date-time */
      at: string;
      /** Format: date-time */
      declinedAt?: string;
      /** Format: date-time */
      cancelledAt?: string;
    };
    SignInStart: {
      way: components["schemas"]["SignInWay"];
      /** @description Where the link goes. Only for a link by email */
      email?: string;
      /** @description What this computer is called */
      computer: string;
    };
    SignInStarted: {
      /** @description The app keeps it until the link comes */
      secret: string;
      /** @description To open in the browser. Left out for a link by email */
      page?: string;
    };
    SignInFinish: {
      secret: string;
      link: string;
    };
    SignedIn: {
      email: string;
      /** @description Left out when nobody here has invited this address */
      session?: string;
      /** @description An invited person has a session too */
      joined: boolean;
    };
    Invitation: {
      id: string;
      organisation: string;
      /** @description The name of who sent it. Left out when that is not known */
      invitedBy?: string;
      role: components["schemas"]["Role"];
      /**
       * Format: date-time
       * @description When it was sent
       */
      at?: string;
      /** @description How many apps they would see */
      apps: number;
    };
    InvitationAnswer: {
      joins: boolean;
    };
    Computers: {
      email: string;
      /** @description How long a computer stays signed in after its last use */
      days: number;
      computers: components["schemas"]["SignedInComputer"][];
    };
    SignedInComputer: {
      id: string;
      name: string;
      /** @description The one that asks */
      current: boolean;
      /** @description The server runs on it */
      local: boolean;
      /** @description An agent works there now */
      works: boolean;
      /** Format: date-time */
      signedInAt: string;
      /** Format: date-time */
      usedAt: string;
    };
    AppDetails: {
      app: components["schemas"]["App"];
      repositories: components["schemas"]["Repository"][];
      /** @description What they call, and by what they are called, also of other apps */
      agreements: components["schemas"]["Agreement"][];
      /** Format: date-time */
      lastActiveAt: string;
    };
    AppChange: {
      /** @description The revision of the app the person started from */
      revision: number;
      name: string;
      key: components["schemas"]["AppKey"];
      /** @description The repository that holds the documents. Left out for none */
      docsRepositoryId?: string;
    };
    ArchiveApp: {
      archived: boolean;
    };
    MoreRepositories: {
      connectionId: string;
      repositories: components["schemas"]["ChosenRepository"][];
      /** @description Those that were found and that the person confirmed */
      calls?: components["schemas"]["FoundCall"][];
    };
    RepositoryChange: {
      /** @description The revision of the app the person started from */
      revision: number;
      languages: string[];
      run: components["schemas"]["FoundRun"];
    };
    CallsChange: {
      /** @description The look at the repositories of this app */
      connectionId: string;
      /** @description New ones, and those that are about other names by now. The keys are the ids of the repositories */
      add: components["schemas"]["FoundCall"][];
      /** @description Agreements that are not in the code any more */
      removeIds: string[];
    };
    TestAddress: {
      address: string;
    };
    /** @description Where a service answers that cannot run on every computer */
    TestEnvironment: {
      address: string;
      /** @description Who said yes to it */
      personId: string;
      /** Format: date-time */
      at: string;
    };
    AppRequest: {
      /** @description Which app, and what for */
      text: string;
    };
    AppShort: {
      id: string;
      name: string;
      key: components["schemas"]["AppKey"];
      /** @description Key of the strategy */
      strategy: string;
      archived: boolean;
      /** @description What a change of its rules starts from */
      revision: number;
      /** @description Who takes a kind of decision, where it differs from the default */
      decisionRules?: {
        [key: string]: components["schemas"]["RoleRule"];
      };
      repositories: {
        id: string;
        name: string;
      }[];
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
    KeptStrategy: {
      key: string;
      /** @description The key of the built-in one that it was made from */
      base: string;
      /** @description The id of the person */
      madeBy?: string;
      strategy: components["schemas"]["Strategy"];
    };
    StrategyRow: {
      key: string;
      base: string;
      /** @description The id of the person */
      madeBy?: string;
      /** @description A built-in one that is not in its first form */
      edited: boolean;
      strategy: components["schemas"]["Strategy"];
      /** @description The apps that follow it. Left out for those who may not see the settings */
      apps?: {
        id: string;
        name: string;
      }[];
    };
    StrategyList: {
      /** @description New apps start in this one */
      defaultKey: string;
      /** @description A person chose the default. Otherwise it is the usual one */
      defaultChosen: boolean;
      strategies: components["schemas"]["StrategyRow"][];
    };
    StrategyCopy: {
      /** @description The key of the one to start from */
      copyOf: string;
      name: string;
    };
    /** @enum {string} */
    StrategyPart: "name" | "stages" | "review" | "tests" | "reader" | "limits";
    StrategyChoice: {
      /** @description The key */
      strategy: string;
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
      /** @description The work it is for */
      when: string;
      /** @description Small tasks to try it with */
      samples: string[];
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
      /** @description An agent can really use it. The others are not offered */
      connected: boolean;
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
      /** @description The ways that this event cannot go */
      never?: ("inbox" | "desktop" | "email")[];
      /** @description The ways that cannot be switched off */
      always?: ("inbox" | "desktop" | "email")[];
    };
    /** @description In the time zone of the organisation. Desktop and email wait until they end. The Inbox still fills */
    QuietHours: {
      on: boolean;
      from: number;
      until: number;
    };
    /**
     * @description digest: one email at 09:00 with everything since the last
     * @enum {string}
     */
    EmailWhen: "now" | "digest" | "off";
    NotificationChoice: {
      key: components["schemas"]["NotificationKey"];
      inbox: boolean;
      desktop: boolean;
      email: boolean;
    };
    NotificationSettings: {
      events: components["schemas"]["NotificationChoice"][];
      email: components["schemas"]["EmailWhen"];
      quiet: components["schemas"]["QuietHours"];
    };
    NotificationView: {
      events: components["schemas"]["NotificationEvent"][];
      email: components["schemas"]["EmailWhen"];
      quiet: components["schemas"]["QuietHours"];
      /** @description Whether this server has a mail server and the person an address */
      sendsEmail: boolean;
    };
    TakeNotices: {
      /** @description The app is in front of the person */
      front: boolean;
    };
    Notice: {
      title: string;
      text: string;
      /** @description The page that it opens */
      path: string;
    };
    NoticesTaken: {
      notice?: components["schemas"]["Notice"];
      /**
       * Format: date-time
       * @description Quiet hours hold something back until then
       */
      againAt?: string;
    };
    NotificationDefaults: {
      events: components["schemas"]["NotificationEvent"][];
      email: components["schemas"]["EmailWhen"];
      quiet: components["schemas"]["QuietHours"];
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
    /** @description Not possible now. The code and the message say why */
    Refused: {
      headers: {
        [name: string]: unknown;
      };
      content: {
        "application/json": components["schemas"]["Error"];
      };
    };
    /** @description Somebody else saved first. Both versions come back */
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
    itemKind: components["schemas"]["ItemKind"];
    itemId: string;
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
  getMe: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The person and the table */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Me"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  getCounts: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The numbers in the menu */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Counts"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  getFirstSteps: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The facts behind the steps */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FirstSteps"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  getSinceLastVisit: {
    parameters: {
      query: {
        from: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Of the items of the person, and of all when they work alone */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SinceLastVisit"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
    };
  };
  getInbox: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Cards and news, the oldest first */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Inbox"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  getUsage: {
    parameters: {
      query?: {
        /** @description The app of the month. Left out, all apps together */
        appId?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The numbers of the usage panel */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["UsagePanel"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
    };
  };
  listAttachments: {
    parameters: {
      query: {
        itemKind: components["schemas"]["AttachedTo"];
        itemId: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The attachments, the oldest first */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Attachment"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  attachFile: {
    parameters: {
      query: {
        itemKind: components["schemas"]["AttachedTo"];
        itemId: string;
        name: string;
        /** @description May the agent read it */
        forAgent: boolean;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": string;
      };
    };
    responses: {
      /** @description The new attachment */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Attachment"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  attachLink: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NewLink"];
      };
    };
    responses: {
      /** @description The new attachment */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Attachment"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  removeAttachment: {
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
      /** @description It is gone */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  changeAttachment: {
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
        "application/json": components["schemas"]["AttachmentChange"];
      };
    };
    responses: {
      /** @description The attachment now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Attachment"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getAttachedFile: {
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
      /** @description The file, always to be saved and never shown as a page */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  listChats: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The chats that were not taken off the list */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Chat"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  createChat: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NewChat"];
      };
    };
    responses: {
      /** @description The chat */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Chat"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getChat: {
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
      /** @description The chat */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Chat"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  deleteChat: {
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
      /** @description Deleted */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeChat: {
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
        "application/json": components["schemas"]["ChatChange"];
      };
    };
    responses: {
      /** @description The saved chat */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Chat"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
    };
  };
  listMessages: {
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
      /** @description The messages */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  createMessage: {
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
        "application/json": components["schemas"]["NewMessage"];
      };
    };
    responses: {
      /** @description The message */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  changeMessage: {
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
        "application/json": components["schemas"]["MessageChange"];
      };
    };
    responses: {
      /** @description The saved message */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
    };
  };
  moveChat: {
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
        "application/json": components["schemas"]["MoveChat"];
      };
    };
    responses: {
      /** @description The chat */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Chat"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  stopMessage: {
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
      /** @description The message */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  readMessageAgain: {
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
      /** @description The message */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  answerWish: {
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
        "application/json": components["schemas"]["WishAnswer"];
      };
    };
    responses: {
      /** @description The message with its wishes */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  takeMessage: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TakeMessage"];
      };
    };
    responses: {
      /** @description The message to answer */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MessageWork"];
        };
      };
      /** @description Nothing waits */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      409: components["responses"]["Refused"];
    };
  };
  messageWaits: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Whether one waits */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MessageWaits"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  reportReading: {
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
        "application/json": components["schemas"]["ReadSoFar"];
      };
    };
    responses: {
      /** @description Shown */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  answerMessage: {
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
        "application/json": components["schemas"]["MessageAnswer"];
      };
    };
    responses: {
      /** @description The message that was answered */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listPeople: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The people */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PersonShort"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  listPeopleDetails: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The people */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PeopleList"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  changePerson: {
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
        "application/json": components["schemas"]["PersonChange"];
      };
    };
    responses: {
      /** @description Changed */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      /** @description It cannot be done as things are */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  getPersonHolds: {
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
      /** @description What they hold */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PersonHolds"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  setStandIn: {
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
        "application/json": components["schemas"]["StandInChange"];
      };
    };
    responses: {
      /** @description Named */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      /** @description It cannot be done as things are */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  endStandIn: {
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
      /** @description Ended */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  deactivatePerson: {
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
        "application/json": components["schemas"]["Deactivation"];
      };
    };
    responses: {
      /** @description Who has it now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["HandedOver"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      /** @description It cannot be done as things are */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  reactivatePerson: {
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
      /** @description Active again */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      /** @description It cannot be done as things are */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  inviteAgain: {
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
      /** @description Invited again */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      /** @description It cannot be done as things are */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  cancelInvitation: {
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
      /** @description Taken back */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      /** @description It cannot be done as things are */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  invitePeople: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["InvitePeople"];
      };
    };
    responses: {
      /** @description The people of these invitations */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PersonShort"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description Somebody with this email is there already */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  listApps: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The apps */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppShort"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  createApp: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NewApp"];
      };
    };
    responses: {
      /** @description The new app */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppShort"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  readOrganisation: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The settings */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["General"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  setUpOrganisation: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OrganisationSetup"];
      };
    };
    responses: {
      /** @description The person with their organisation */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Me"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  deleteOrganisation: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OrganisationDeletion"];
      };
    };
    responses: {
      /** @description It is gone, and so are all sessions */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description Agents are working */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  changeOrganisation: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OrganisationChange"];
      };
    };
    responses: {
      /** @description The settings */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["General"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description Somebody else saved first */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offerOwnership: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OwnerOffer"];
      };
    };
    responses: {
      /** @description The settings */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["General"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description Somebody is asked already, or this person cannot become the Owner */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  takeBackOwnership: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The settings */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["General"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description Nobody is asked */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  answerOwnership: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OwnerAnswer"];
      };
    };
    responses: {
      /** @description It was done */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description Nobody asks any more */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  exportOrganisation: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The file */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  readMove: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Move"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  startMove: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MoveStart"];
      };
    };
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Move"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description The code does not work, or the server is not empty */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  breakOffMove: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Move"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description It cannot be broken off any more */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  proveSignIn: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MoveSignIn"];
      };
    };
    responses: {
      /** @description Where to go on */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MovePage"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description The move is not at this point */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  provenSignIn: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MoveLink"];
      };
    };
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Move"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description The link does not work, or it is somebody else */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  finishMove: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Move"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description The move is not at this point */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  startMoveBack: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Move"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description The app works on this computer already */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  deleteOldData: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Move"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description There is no such data */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  readArrival: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArrivalNow"];
        };
      };
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  beginArrival: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ArrivalStart"];
      };
    };
    responses: {
      /** @description What the rest of the move needs */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArrivalStarted"];
        };
      };
      400: components["responses"]["Invalid"];
      /** @description The set-up code is wrong, too old or used, or somebody else is moving in */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  breakOffArrival: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArrivalNow"];
        };
      };
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  bringFile: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": string;
      };
    };
    responses: {
      /** @description It is kept */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  bringRecords: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": string;
      };
    };
    responses: {
      /** @description What the server holds now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CopySums"];
        };
      };
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  finishArrival: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArrivalNow"];
        };
      };
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  readDeparture: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArrivalNow"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  beginDeparture: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description What the rest of the move needs */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DepartureStarted"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description Somebody is moving it already */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  breakOffDeparture: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArrivalNow"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  takeFile: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The file */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  takeRecords: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The entries */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  finishDeparture: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArrivalNow"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      /** @description This move is over */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  signInWithCode: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SignInCode"];
      };
    };
    responses: {
      /** @description Who it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SignedIn"];
        };
      };
      400: components["responses"]["Invalid"];
      /** @description The code is wrong, too old or used */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  listToolChecks: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The tools of the person who asks */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ToolChecks"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  checkTools: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CheckTools"];
      };
    };
    responses: {
      /** @description The tools of the person who asks */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ToolChecks"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
    };
  };
  takeToolChecks: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The keys of the tools. Each is given out once */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ToolsToCheck"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  reportToolCheck: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        tool: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ToolCheckResult"];
      };
    };
    responses: {
      /** @description The tools of the person who asks */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ToolChecks"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
    };
  };
  getOpening: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Opening"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  openResult: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How far it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Opening"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  closeResult: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description It ends */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  playMessage: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlayMessage"];
      };
    };
    responses: {
      /** @description On its way. Look at the opening for the answer of the app */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Opening"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  takeOpening: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Given out once */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OpeningWork"];
        };
      };
      /** @description Nothing to do */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  reportOpening: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OpeningReport"];
      };
    };
    responses: {
      /** @description Kept */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
    };
  };
  getNewProductWork: {
    parameters: {
      query: {
        strategy: string;
        /** @description The tool and the model, with a slash between them */
        small?: string;
        standard?: string;
        strong?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description What a person sees before the yes */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FirstWork"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  beginProduct: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["BeginProduct"];
      };
    };
    responses: {
      /** @description Being made */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Connection"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      /** @description It is not the last suggestion, or something else would work now */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  connectCode: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ConnectCode"];
      };
    };
    responses: {
      /** @description What is known so far */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Connection"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  takeConnection: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Given out once */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ConnectionWork"];
        };
      };
      /** @description Nothing to do */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  getConnection: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description What is known so far */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Connection"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
    };
  };
  goOnConnecting: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ConnectionStep"];
      };
    };
    responses: {
      /** @description What is known so far */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Connection"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
    };
  };
  forgetConnection: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Forgotten */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
    };
  };
  reportConnection: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ConnectionReport"];
      };
    };
    responses: {
      /** @description What is known so far */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Connection"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
    };
  };
  reportToolsHere: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ToolsReport"];
      };
    };
    responses: {
      /** @description Kept */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
    };
  };
  getMergeQueue: {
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
      /** @description The queue, in its order */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MergeQueue"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getFirstWork: {
    parameters: {
      query?: {
        /** @description The tool and the model, with a slash between them */
        small?: string;
        standard?: string;
        strong?: string;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description What a person is asked before the first job */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FirstWork"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  agreeFirstWork: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AgreeFirstWork"];
      };
    };
    responses: {
      /** @description As it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FirstWork"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      /** @description Something else would work now */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  getCodeMap: {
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
      /** @description What a person is shown before the reading */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CodeReading"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  keepCodeMap: {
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
        "application/json": components["schemas"]["KeepCodeMap"];
      };
    };
    responses: {
      /** @description As it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CodeReading"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  readCode: {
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
        "application/json": components["schemas"]["ReadCode"];
      };
    };
    responses: {
      /** @description The chat */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Chat"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listRepositories: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The repositories */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Repository"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  getRepository: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The repository */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Repository"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  changeAccess: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AccessChanges"];
      };
    };
    responses: {
      /** @description The table as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AccessTable"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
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
  listRuns: {
    parameters: {
      query?: {
        itemKind?: components["schemas"]["ItemKind"];
        itemId?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The runs */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RunList"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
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
  deleteDraft: {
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
      /** @description Deleted */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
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
  listIdeaProgress: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description One for each idea that the person sees */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["IdeasProgress"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  getIdeaConversation: {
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
      /** @description What happened */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ItemConversation"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  writeAboutIdea: {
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
        "application/json": components["schemas"]["NewItemMessage"];
      };
    };
    responses: {
      /** @description The conversation with the message */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ItemConversation"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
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
  listTicketProgress: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description One for each ticket that has tasks, checks or an agent at work */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TicketProgress"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  findTicketOrigin: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TicketOriginQuestion"];
      };
    };
    responses: {
      /** @description The ticket, or nothing */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TicketOrigin"];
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
  getTicketConversation: {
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
      /** @description What happened */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ItemConversation"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getChecks: {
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
      /** @description The checks in their order, and what this person may do */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TicketChecks"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getCheckPicture: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        picture: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The picture, always to be saved and never shown as a page */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getChanges: {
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
      /** @description The summary, the findings and the files of each part */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TicketChanges"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getConflict: {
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
      /** @description Both versions, and the check of a result by hand */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TicketConflict"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getChangedFile: {
    parameters: {
      query: {
        /** @description The id of a checkpoint of this ticket */
        checkpoint: string;
        path: string;
        /** @description The id of an earlier checkpoint of the same job. Then only what changed after it */
        since?: string;
      };
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The lines */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FileChange"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  writeAboutTicket: {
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
        "application/json": components["schemas"]["NewItemMessage"];
      };
    };
    responses: {
      /** @description The conversation with the message */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ItemConversation"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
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
  getReleaseHistory: {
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
      /** @description The changes */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["HistoryLine"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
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
  listTicketAgreements: {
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
      /** @description The agreements */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Agreement"][];
        };
      };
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
  start: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StartCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  decide: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DecideCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  sendBack: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SendBackCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  runChecks: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RunChecksCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  checkByHand: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CheckByHandCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  comment: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CommentCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  settleFinding: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SettleFindingCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeRules: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ChangeRulesCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  checkConflict: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CheckConflictCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  takeBack: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TakeBackCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  startNow: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StartNowCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  passOn: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PassOnCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  remind: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RemindCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  cancel: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CancelCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  pause: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PauseCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  continueWork: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ContinueCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  pauseAll: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PauseAllCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  continueAll: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PauseAllCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  handOff: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["HandOffCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  getHandOffChoices: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The models */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["HandOffChoices"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listStrategies: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description All strategies as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StrategyList"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  copyStrategy: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StrategyCopy"];
      };
    };
    responses: {
      /** @description All strategies as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StrategyList"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeStrategy: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Strategy"];
      };
    };
    responses: {
      /** @description All strategies as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StrategyList"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  deleteStrategy: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description All strategies as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StrategyList"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  resetStrategy: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description All strategies as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StrategyList"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  setDefaultStrategy: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StrategyChoice"];
      };
    };
    responses: {
      /** @description All strategies as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StrategyList"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listAppDetails: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The apps, also those that are archived */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  changeApp: {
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
        "application/json": components["schemas"]["AppChange"];
      };
    };
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  archiveApp: {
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
        "application/json": components["schemas"]["ArchiveApp"];
      };
    };
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  addRepositories: {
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
        "application/json": components["schemas"]["MoreRepositories"];
      };
    };
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeRepository: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        repositoryId: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RepositoryChange"];
      };
    };
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  takeOutRepository: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        repositoryId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeCalls: {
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
        "application/json": components["schemas"]["CallsChange"];
      };
    };
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  nameTestEnvironment: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        repositoryId: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TestAddress"];
      };
    };
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  forgetTestEnvironment: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        repositoryId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppDetails"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  requestApp: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AppRequest"];
      };
    };
    responses: {
      /** @description The card that waits for them */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Decision"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      409: components["responses"]["Refused"];
    };
  };
  moveApp: {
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
        "application/json": components["schemas"]["StrategyChoice"];
      };
    };
    responses: {
      /** @description All strategies as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StrategyList"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listProviders: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The coding tools */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ProviderList"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  remindToSignIn: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
        personId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The coding tools */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ProviderList"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  takeBackReminder: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
        personId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The coding tools */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ProviderList"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getProviderRules: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The rules, with the usual ones where nothing was set */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ProviderRules"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  setProviderRules: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ProviderRules"];
      };
    };
    responses: {
      /** @description The rules */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ProviderRules"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  takeOver: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TakeOverCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  askOwner: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AskOwnerCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  testByHand: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ByHandCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  handBack: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["HandBackCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeDocument: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ChangeDocumentCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
    };
  };
  commentOnDocument: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CommentOnDocumentCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  answerComment: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AnswerCommentCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  commentOnScreen: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CommentOnScreenCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeScreenComment: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ChangeScreenCommentCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  requestScreenChange: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RequestScreenChangeCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  askDesigner: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AskDesignerCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeScreenText: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ChangeScreenTextCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  undoDrawing: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["UndoDrawingCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  wantIdea: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["WantCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  declineIdea: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DeclineCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  bringDocument: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["BringDocumentCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  sendIdea: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SendIdeaCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  reopenIdea: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReopenCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  promote: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PromoteCommand"];
      };
    };
    responses: {
      /** @description The new idea, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  stepRelease: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReleaseStepCommand"];
      };
    };
    responses: {
      /** @description Done, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  getReleaseNote: {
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
      /** @description The note */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ReleaseNote"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  wordNote: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["WordNoteCommand"];
      };
    };
    responses: {
      /** @description It is asked for, also when it was asked for before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  getGoLive: {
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
      /** @description The steps, in the order to do them */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["GoLive"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  markTodo: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MarkTodoCommand"];
      };
    };
    responses: {
      /** @description Marked, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeMergeOrder: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MergeOrderCommand"];
      };
    };
    responses: {
      /** @description Done, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  archiveIdea: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ArchiveCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  resolveComment: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ResolveCommentCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  suggestChange: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SuggestChangeCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  answerSuggestion: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AnswerSuggestionCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  handIn: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["HandInCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  ask: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AskCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  blocked: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["BlockedCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  brokeOff: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["BrokeOffCommand"];
      };
    };
    responses: {
      /** @description The answer, also when it was sent before */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CommandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeDecisionRule: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        kind: components["schemas"]["DecisionKind"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DecisionRuleChange"];
      };
    };
    responses: {
      /** @description The app as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["App"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Conflict"];
    };
  };
  aiTeam: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description What new tasks use */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AiTeam"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  setAiTeam: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AiTeamChange"];
      };
    };
    responses: {
      /** @description The agents as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AiTeam"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  priceAiTeam: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AiTeamChange"];
      };
    };
    responses: {
      /** @description The price now and then */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TeamPrice"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  makeAgent: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NewAgent"];
      };
    };
    responses: {
      /** @description The draft */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TeamAgent"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  throwAgentAway: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The agents as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AiTeam"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  addAgent: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DraftAgent"];
      };
    };
    responses: {
      /** @description The agents as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AiTeam"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  askAboutInstructions: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AboutInstructions"];
      };
    };
    responses: {
      /** @description The message */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  readKnowledge: {
    parameters: {
      query?: {
        /** @description Only pages with these words in their title, a heading or their text */
        find?: string;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["KnowledgeTree"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  makeFolder: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NewFolder"];
      };
    };
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["KnowledgeTree"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeFolder: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        folderId: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["FolderChange"];
      };
    };
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["KnowledgeTree"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  readPage: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        pageId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PageView"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  answerPageDraft: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        pageId: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PageDraftAnswer"];
      };
    };
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["KnowledgeTree"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  commentOnPage: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        pageId: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NewPageComment"];
      };
    };
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PageView"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  deletePageComment: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        pageId: string;
        commentId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PageView"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeGap: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        gapId: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["GapChange"];
      };
    };
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["KnowledgeTree"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  draftGap: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        gapId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description How it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["KnowledgeTree"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listSkills: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description All skills */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SkillLine"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  makeSkill: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NewSkill"];
      };
    };
    responses: {
      /** @description The draft */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SkillPage"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  readSkill: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The skill */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SkillPage"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  changeSkill: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SkillChange"];
      };
    };
    responses: {
      /** @description The skill as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SkillPage"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  deleteSkill: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The skills that are left */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SkillLine"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  switchSkill: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        key: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SkillSwitch"];
      };
    };
    responses: {
      /** @description The skill as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SkillPage"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  askAboutSkill: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AboutSkill"];
      };
    };
    responses: {
      /** @description The message */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Message"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  toolRules: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The rules that hold now, the usual ones where nobody set any */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ToolRules"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  setToolRules: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ToolRulesChange"];
      };
    };
    responses: {
      /** @description The rules as they are now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ToolRules"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  takeJob: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TakeJob"];
      };
    };
    responses: {
      /** @description The job, with its token */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["JobDelivery"];
        };
      };
      /** @description There is no job now */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      409: components["responses"]["Refused"];
    };
  };
  renewJob: {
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
        "application/json": components["schemas"]["RenewJob"];
      };
    };
    responses: {
      /** @description The job, and whether it is paused */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["JobKept"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listJobsByHand: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["JobsByHandQuestion"];
      };
    };
    responses: {
      /** @description The jobs */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["JobsByHand"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      409: components["responses"]["Refused"];
    };
  };
  reportByHand: {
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
        "application/json": components["schemas"]["ByHandReport"];
      };
    };
    responses: {
      /** @description The job as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ByHandAnswer"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  messageJob: {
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
        "application/json": components["schemas"]["NewJobMessage"];
      };
    };
    responses: {
      /** @description The job with the message */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listDocuments: {
    parameters: {
      query: {
        itemKind: components["parameters"]["itemKind"];
        itemId: components["parameters"]["itemId"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The documents */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Document"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getDocument: {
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
      /** @description The document */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Document"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  listDocumentVersions: {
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
      /** @description The versions, without their text */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Document"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getDocumentVersion: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: components["parameters"]["id"];
        version: number;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The document as it was in this version */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Document"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  listDocumentComments: {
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
      /** @description The comments */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DocumentComment"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  listSuggestions: {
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
      /** @description The suggestions */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Suggestion"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getDesigns: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The designs */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Designs"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  listDesignWrites: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The files */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DesignWrite"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
    };
  };
  getDesignChat: {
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
      /** @description The chat */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DesignChat"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  reportDesigns: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DesignFolder"];
      };
    };
    responses: {
      /** @description The texts that are missing */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DesignsWanted"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  sendDesignText: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DesignText"];
      };
    };
    responses: {
      /** @description It is kept */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getScreen: {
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
      /** @description The screen */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ScreenDetail"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  showDesign: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The file. It runs no scripts and reaches no network */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "text/html": string;
        };
      };
      404: components["responses"]["NotFound"];
    };
  };
  listFiledDocuments: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description What stands in which file */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FiledDocument"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  reportFiledDocuments: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["FiledReport"];
      };
    };
    responses: {
      /** @description What stands in which file now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FiledDocument"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  listDecisions: {
    parameters: {
      query: {
        itemKind: components["parameters"]["itemKind"];
        itemId: components["parameters"]["itemId"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The decisions */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Decision"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getDecision: {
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
      /** @description The decision */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Decision"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  listStageRuns: {
    parameters: {
      query: {
        itemKind: components["parameters"]["itemKind"];
        itemId: components["parameters"]["itemId"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The stage runs */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StageRun"][];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getJobMaterial: {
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
        "application/json": components["schemas"]["ToolsHere"];
      };
    };
    responses: {
      /** @description The material */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["JobMaterial"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  getJobFile: {
    parameters: {
      query: {
        attachmentId: string;
      };
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The file */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  keepPicture: {
    parameters: {
      query: {
        delivery: number;
        /** @description The path that the tests gave it */
        name: string;
      };
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": string;
      };
    };
    responses: {
      /** @description The picture that is kept */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TestPicture"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  keepCheckpoint: {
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
        "application/json": components["schemas"]["NewCheckpoint"];
      };
    };
    responses: {
      /** @description The checkpoint that is kept */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Checkpoint"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  listRunSteps: {
    parameters: {
      query?: {
        /** @description Only steps with a higher number */
        after?: number;
      };
      header?: never;
      path: {
        id: components["parameters"]["id"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Up to 1000 steps, and whether there are more */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RunSteps"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  keepRunSteps: {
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
        "application/json": components["schemas"]["NewRunSteps"];
      };
    };
    responses: {
      /** @description Up to which number the log is complete */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RunStepsKept"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  getRun: {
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
      /** @description The run */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RunDetail"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  listBriefings: {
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
      /** @description The briefings */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Briefing"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  keepBriefing: {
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
        "application/json": components["schemas"]["NewBriefing"];
      };
    };
    responses: {
      /** @description The briefing that is kept */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Briefing"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  getCosts: {
    parameters: {
      query?: {
        appId?: string;
        ideaId?: string;
        ticketId?: string;
        releaseId?: string;
        jobId?: string;
        from?: string;
        /** @description Not included */
        to?: string;
        by?: components["schemas"]["CostGroupBy"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The sum, and one for each group */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Costs"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getActivity: {
    parameters: {
      query?: {
        kind?: components["schemas"]["ActivityKind"];
        /** @description One app. "organisation" is what is about no single app */
        appId?: string;
        personId?: string;
        /** @description Only entries before this number */
        before?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The entries */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ActivityList"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
    };
  };
  restoreSetting: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RestoreSetting"];
      };
    };
    responses: {
      /** @description Restored */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  getCostOverview: {
    parameters: {
      query?: {
        /** @description Left out, it is the month */
        period?: components["schemas"]["CostPeriod"];
        /** @description Left out, it is the app */
        by?: components["schemas"]["CostRowBy"];
        appId?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The sums and the rows */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CostOverview"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  setMonthLimit: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MonthLimit"];
      };
    };
    responses: {
      /** @description The limit as it is now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MonthLimit"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
      409: components["responses"]["Refused"];
    };
  };
  getCostRequest: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description When they asked */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CostRequest"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  askForCosts: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description When they asked */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CostRequest"];
        };
      };
      401: components["responses"]["NotSignedIn"];
      409: components["responses"]["Refused"];
    };
  };
  takeBackCostRequest: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Not asked */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CostRequest"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  getCostEstimate: {
    parameters: {
      query?: {
        itemKind?: components["schemas"]["ItemKind"];
        itemId?: string;
        /** @description An app. What the first step of a new idea usually costs there, before there is an idea */
        firstStepIn?: string;
        /** @description Only for a ticket. What it will cost when it is sent back to the build now */
        again?: boolean;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The range, and what is left of the limits */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CostEstimate"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      403: components["responses"]["NotAllowed"];
      404: components["responses"]["NotFound"];
    };
  };
  getSignIn: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The ways */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SignInWays"];
        };
      };
    };
  };
  startSignIn: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SignInStart"];
      };
    };
    responses: {
      /** @description What to keep, and which page to open */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SignInStarted"];
        };
      };
      400: components["responses"]["Invalid"];
      /** @description This way is not offered for the person, or too many links were sent */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  finishSignIn: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SignInFinish"];
      };
    };
    responses: {
      /** @description Who it is */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SignedIn"];
        };
      };
      400: components["responses"]["Invalid"];
      /** @description The link was used, is too old or belongs to another computer */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  signInBack: {
    parameters: {
      query?: {
        state?: string;
        code?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The page. It runs no scripts */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "text/html": string;
        };
      };
      /** @description A page that says why it did not work */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "text/html": string;
        };
      };
    };
  };
  signInLink: {
    parameters: {
      query?: {
        link?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The page. It runs no scripts */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "text/html": string;
        };
      };
      /** @description A page that says why it did not work */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "text/html": string;
        };
      };
    };
  };
  openPage: {
    parameters: {
      query?: {
        page?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The page. It runs no scripts */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "text/html": string;
        };
      };
    };
  };
  getNotifications: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The choices, with the defaults where nothing was chosen */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NotificationView"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  setNotifications: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NotificationSettings"];
      };
    };
    responses: {
      /** @description The choices now */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NotificationView"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
    };
  };
  takeNotices: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TakeNotices"];
      };
    };
    responses: {
      /** @description What to show, or when to ask again */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NoticesTaken"];
        };
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
    };
  };
  listInvitations: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The invitations */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Invitation"][];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  answerInvitation: {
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
        "application/json": components["schemas"]["InvitationAnswer"];
      };
    };
    responses: {
      /** @description Answered */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      400: components["responses"]["Invalid"];
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
    };
  };
  listComputers: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The computers */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Computers"];
        };
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  signOutElsewhere: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Signed out there */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
    };
  };
  signOut: {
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
      /** @description Signed out there */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      401: components["responses"]["NotSignedIn"];
      404: components["responses"]["NotFound"];
      /** @description The app works on this computer only, without a sign-in */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
}
