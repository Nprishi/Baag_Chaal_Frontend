    const canvas = document.getElementById("board-canvas");
    const ctx = canvas.getContext("2d");

    const screens = {
      MAIN_MENU: document.getElementById("main-menu"),
      MODE_SELECTION: document.getElementById("mode-screen"),
      ROLE_SELECTION: document.getElementById("role-screen"),
      ONLINE_PROFILE: document.getElementById("online-profile-screen"),
      ONLINE_LOBBY: document.getElementById("online-lobby-screen"),
      ONLINE_WAIT: document.getElementById("online-wait-screen"),
      GAMEPLAY: document.getElementById("gameplay-screen")
    };

    const PROFILE_STORAGE_KEY = "baaghChalOnlineProfile";
    const LIFELINE_COST = 100;
    const MIN_MATCH_COINS = 20;
    const API_BASE_URL = window.BAAGH_CHAL_API_BASE_URL || "";

    function apiSetupHint() {
      if (!API_BASE_URL) {
        return "If the frontend and backend are deployed separately, set window.BAAGH_CHAL_API_URL in frontend/config.js to the backend's public URL.";
      }
      if (["localhost", "127.0.0.1"].includes(window.location.hostname)) {
        return "Start the backend with npm start and confirm it is listening on port 3000.";
      }
      return "Check that the backend is running and FRONTEND_ORIGINS includes this site's exact origin.";
    }

    async function requestApi(path, options, allowUnauthorized = false) {
      const apiOrigin = API_BASE_URL || window.location.origin;
      let response;
      try {
        response = await fetch(`${API_BASE_URL}${path}`, options);
      } catch (error) {
        const cause = error instanceof Error ? ` ${error.message}` : "";
        throw new Error(`Could not reach the game API at ${apiOrigin}.${cause} ${apiSetupHint()}`);
      }

      const responseText = await response.text();
      let result = null;
      if (responseText) {
        try {
          result = JSON.parse(responseText);
        } catch {
          if (response.ok) {
            throw new Error(`The game API at ${apiOrigin} returned an invalid response. ${apiSetupHint()}`);
          }
        }
      }

      if (!response.ok) {
        if (allowUnauthorized && response.status === 401 && result && result.error) {
          return null;
        }
        const message = result && typeof result.error === "string"
          ? result.error
          : `The game API at ${apiOrigin} returned HTTP ${response.status}. ${apiSetupHint()}`;
        throw new Error(message);
      }
      if (!result || typeof result !== "object" || Array.isArray(result)) {
        throw new Error(`The game API at ${apiOrigin} returned an empty or invalid response. ${apiSetupHint()}`);
      }
      return result;
    }

    function readSavedProfile() {
      const saved = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (!saved) return null;
      try {
        return JSON.parse(saved);
      } catch {
        localStorage.removeItem(PROFILE_STORAGE_KEY);
        return null;
      }
    }

    function setOnlineMessage(message) {
      document.getElementById("online-wait-message").textContent = message;
    }

    function openOnlineLobby() {
      app.screen = "ONLINE_LOBBY";
      document.getElementById("online-wallet-label").textContent =
        `${app.online.player.nickname} · ${app.online.player.coins} virtual coins`;
      showScreen("ONLINE_LOBBY");
    }

    function updateOnlineMatch(state, finished = false) {
      if (
        app.online.match &&
        app.online.match.matchId !== state.matchId
      ) {
        app.online.rematchRequested = false;
      }
      app.mode = ONLINE_MODE;
      app.online.match = state;
      app.online.friendCode = state.code || "";
      app.online.pending = false;
      app.online.lifelineMode = "";
      app.online.playerRole = state.playerRole;
      app.online.player = state.wallet || app.online.player;
      app.online.opponent = state.opponent;
      app.online.opponentWallet = state.opponentWallet || state.opponent;
      app.online.match.history = state.history || [];
      app.game = state.game;
      if (state.statusMessage) app.game.statusMessage = state.statusMessage;
      app.matchHistory = app.online.match.history.map(text => ({ text }));
      showScreen("GAMEPLAY");
      renderAll();
      if (finished) {
        document.getElementById("gameover-modal").classList.add("show");
      }
    }

    async function connectOnlineSocket(token) {
      if (app.online.socket) app.online.socket.disconnect();
      await window.loadBaaghSocketClient();
      const socket = io(API_BASE_URL || undefined, { auth: { token } });
      app.online.socket = socket;

      socket.on("connect", () => {
        if (!app.online.match) openOnlineLobby();
      });
      socket.on("connect_error", error => {
        const message = error && error.message
          ? error.message
          : "Could not connect to the online server.";
        document.getElementById("online-profile-note").textContent = message;
        if (app.screen !== "GAMEPLAY") showScreen("ONLINE_PROFILE");
      });
      socket.on("online:error", payload => {
        app.online.pending = false;
        const message = payload && payload.message
          ? payload.message
          : "The online action could not be completed.";
        if (app.mode === ONLINE_MODE && app.game) {
          app.game.statusMessage = message;
          renderAll();
        } else {
          setOnlineMessage(message);
          document.getElementById("online-profile-note").textContent = message;
        }
      });
      socket.on("global:queued", payload => {
        document.getElementById("online-wait-title").textContent =
          "SEARCHING GLOBALLY";
        setOnlineMessage(payload.message);
        document.getElementById("friend-code-card").hidden = true;
        showScreen("ONLINE_WAIT");
      });
      socket.on("global:cancelled", openOnlineLobby);
      socket.on("friend:waiting", payload => {
        app.online.friendCode = payload.code;
        document.getElementById("online-wait-title").textContent =
          "WAITING FOR YOUR FRIEND";
        setOnlineMessage("Share the six-digit room code to start the match.");
        document.getElementById("friend-code-value").textContent = payload.code;
        document.getElementById("friend-code-card").hidden = false;
        showScreen("ONLINE_WAIT");
      });
      socket.on("room:left", () => {
        app.online.match = null;
        app.online.pending = false;
        openOnlineLobby();
      });
      socket.on("match:started", state => updateOnlineMatch(state));
      socket.on("match:state", state => updateOnlineMatch(state));
      socket.on("match:finished", state => updateOnlineMatch(state, true));
      socket.on("match:rematch-vote", payload => {
        if (app.game) {
          app.game.statusMessage =
            `Rematch requested (${payload.votes}/${payload.required}).`;
          renderAll();
        }
      });
      socket.on("match:rematch-denied", payload => {
        app.online.rematchRequested = false;
        if (app.game) {
          app.game.statusMessage = payload.message;
          renderAll();
        }
      });
      socket.on("match:opponent-left", payload => {
        if (payload && payload.forfeited && app.game && app.game.isGameOver) {
          app.online.match.opponentLeft = true;
          app.game.statusMessage += " Your opponent left the match.";
          renderAll();
          return;
        }
        app.online.match = null;
        app.online.pending = false;
        openOnlineLobby();
      });
    }

    async function continueOnlineProfile() {
      const nicknameInput = document.getElementById("online-nickname");
      const nickname = nicknameInput.value.trim();
      if (nickname.length < 2 || nickname.length > 20) {
        nicknameInput.setCustomValidity("Use a nickname 2–20 characters long.");
        nicknameInput.reportValidity();
        return;
      }
      nicknameInput.setCustomValidity("");
      const button = document.getElementById("btn-online-continue");
      button.disabled = true;
      document.getElementById("online-profile-note").textContent =
        "Connecting to the online game...";

      try {
        let profile = readSavedProfile();
        if (profile && profile.token) {
          const result = await requestApi("/api/me", {
            headers: { Authorization: `Bearer ${profile.token}` }
          }, true);
          if (result) {
            profile = { ...profile, player: result.player };
            localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
          } else {
            localStorage.removeItem(PROFILE_STORAGE_KEY);
            profile = null;
          }
        }
        if (!profile || !profile.token) {
          const result = await requestApi("/api/players", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nickname })
          });
          profile = { token: result.token, player: result.player };
          localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
        }
        app.online.token = profile.token;
        app.online.player = profile.player;
        await connectOnlineSocket(profile.token);
      } catch (error) {
        document.getElementById("online-profile-note").textContent =
          error.message || "Could not connect to the online server.";
      } finally {
        button.disabled = false;
      }
    }

    function leaveOnlineRoom(returnToLobby) {
      const socket = app.online.socket;
      app.online.match = null;
      app.online.pending = false;
      app.online.lifelineMode = "";
      const finishLeaving = () => {
        if (returnToLobby && socket && socket.connected) {
          openOnlineLobby();
        } else {
          if (socket) socket.disconnect();
          app.online.socket = null;
          app.mode = SINGLE_PLAYER;
          showScreen("MAIN_MENU");
        }
      };
      if (socket && socket.connected) {
        socket.emit("match:leave", finishLeaving);
      } else if (returnToLobby && socket) {
        openOnlineLobby();
      } else {
        finishLeaving();
      }
    }

    function submitOnlineMove(move) {
      if (!app.online.socket || app.online.pending) return;
      app.online.pending = true;
      app.game.statusMessage = "Sending your move to the match server...";
      app.online.socket.emit("match:move", move);
      renderAll();
    }

    function handleOnlineBoardClick(event) {
      const g = app.game;
      if (
        !g ||
        g.isGameOver ||
        app.online.pending ||
        !app.online.match ||
        g.turn !== app.online.playerRole
      ) {
        return;
      }

      const node = getClickedNode(event.clientX, event.clientY);
      if (!node) return;
      const { row, col } = node;

      if (app.online.lifelineMode === "goat-revive") {
        if (isPositionEmpty(g, row, col)) {
          app.online.pending = true;
          app.online.socket.emit("match:lifeline", {
            kind: "goat-revive",
            row,
            col
          });
          app.online.lifelineMode = "";
          g.statusMessage = "Sending the Goat-revive lifeline...";
          renderAll();
        }
        return;
      }

      if (app.online.lifelineMode === "tiger-teleport") {
        if (g.board[row][col] === TIGER) {
          g.selectedRow = row;
          g.selectedCol = col;
          g.statusMessage = "Choose an empty node for the Tiger teleport.";
          renderAll();
          return;
        }
        if (
          g.selectedRow !== -1 &&
          isPositionEmpty(g, row, col)
        ) {
          app.online.pending = true;
          app.online.socket.emit("match:lifeline", {
            kind: "tiger-teleport",
            fromRow: g.selectedRow,
            fromCol: g.selectedCol,
            row,
            col
          });
          app.online.lifelineMode = "";
          g.selectedRow = -1;
          g.selectedCol = -1;
          g.statusMessage = "Sending the Tiger-teleport lifeline...";
          renderAll();
        }
        return;
      }

      if (g.turn === GOAT_TURN && g.goatsRemaining > 0) {
        if (isPositionEmpty(g, row, col)) {
          submitOnlineMove({
            fromRow: -1,
            fromCol: -1,
            toRow: row,
            toCol: col
          });
        }
        return;
      }

      const piece = g.turn === GOAT_TURN ? GOAT : TIGER;
      if (g.board[row][col] === piece) {
        if (g.selectedRow === row && g.selectedCol === col) {
          g.selectedRow = -1;
          g.selectedCol = -1;
          g.statusMessage = "Selection cleared.";
        } else {
          g.selectedRow = row;
          g.selectedCol = col;
          g.statusMessage = `Selected ${formatOnlinePiece(piece)}. Choose a destination.`;
        }
        renderAll();
        return;
      }

      if (g.selectedRow === -1) return;
      const isLegal = g.turn === GOAT_TURN
        ? isValidGoatMove(g, g.selectedRow, g.selectedCol, row, col)
        : isValidTigerMove(g, g.selectedRow, g.selectedCol, row, col);
      if (isLegal) {
        submitOnlineMove({
          fromRow: g.selectedRow,
          fromCol: g.selectedCol,
          toRow: row,
          toCol: col
        });
      } else {
        g.statusMessage = "That is not a legal move.";
        renderAll();
      }
    }

    function formatOnlinePiece(piece) {
      return piece === GOAT ? "a Goat" : "a Tiger";
    }

    function clearAiTimer() {
      if (app.aiTimer !== null) {
        clearTimeout(app.aiTimer);
        app.aiTimer = null;
      }
    }

    function scheduleComputerTurnIfNeeded() {
      clearAiTimer();
      if (!isComputerTurn()) return;

      app.game.statusMessage =
        app.mode === DEMO_MODE && app.demoRetryMessage
          ? app.demoRetryMessage
          : app.mode === DEMO_MODE || app.mode === FAST_DEMO_MODE
            ? `${getDemoAiName(app.game.turn)} (${getRoleName(app.game.turn)}) is thinking...`
            : "Computer is thinking...";
      app.demoRetryMessage = "";
      renderAll();

      app.aiTimer = setTimeout(() => {
        app.aiTimer = null;
        if (!isComputerTurn()) return;

        const g = app.game;
        const actingTurn = g.turn;
        const previousAiMove =
          app.mode === DEMO_MODE ? app.demoAiMoves[actingTurn] : null;
        if (
          previousAiMove &&
          isDemoBlunder(g, previousAiMove, actingTurn)
        ) {
          app.demoAiMoves[actingTurn] = null;
          app.demoAiMoves[
            actingTurn === GOAT_TURN ? TIGER_TURN : GOAT_TURN
          ] = null;
          app.demoRetryMove = previousAiMove.move;
          app.demoRetryMessage =
            `${getDemoAiName(actingTurn)} (${getRoleName(actingTurn)}) ` +
            "spotted a blunder and is rewinding its move and the opponent's reply.";
          removeLatestMatchMoves(2);
          app.game = cloneGame(previousAiMove.positionBefore);
          scheduleComputerTurnIfNeeded();
          return;
        }

        const positionBefore =
          app.mode === DEMO_MODE ? cloneGame(g) : null;
        const capturesBefore = g.goatsCaptured;
        const fastMove =
          app.mode === FAST_DEMO_MODE ? chooseFastComputerMove(g) : null;
        const choice =
          app.mode === FAST_DEMO_MODE
            ? fastMove
              ? { move: fastMove, score: 0 }
              : null
            : chooseComputerMove(
                g,
                app.mode === DEMO_MODE ? app.demoRetryMove : null
              );
        app.demoRetryMove = null;

        if (!choice) {
          checkGameOver(g);
          renderAll();
          return;
        }

        const move = choice.move;
        if (app.mode === DEMO_MODE) {
          app.demoAiMoves[actingTurn] = {
            positionBefore,
            move,
            score: choice.score,
            searchDepth: AI_SEARCH_DEPTH
          };
        }
        applyMoveWithUndo(g, move);

        if (app.mode === DEMO_MODE || app.mode === FAST_DEMO_MODE) {
          const aiName = getDemoAiName(actingTurn);
          const roleName = getRoleName(actingTurn);
          if (g.goatsCaptured > capturesBefore) {
            g.statusMessage = `${aiName} (${roleName}) captured a Goat.`;
          } else if (move.fromRow === -1) {
            g.statusMessage = `${aiName} (${roleName}) placed a Goat.`;
          } else {
            g.statusMessage = `${aiName} (${roleName}) moved.`;
          }
        } else if (g.goatsCaptured > capturesBefore) {
          g.statusMessage = "Computer captured a Goat! Your turn.";
        } else if (move.fromRow === -1) {
          g.statusMessage = "Computer placed a Goat. Your turn.";
        } else {
          g.statusMessage = "Computer moved. Your turn.";
        }

        recordMatchMove(g, move, actingTurn, capturesBefore);
        checkGameOver(g, actingTurn);
        renderAll();
        scheduleComputerTurnIfNeeded();
      },
      app.mode === DEMO_MODE
        ? DEMO_AI_THINK_MS
        : app.mode === FAST_DEMO_MODE
          ? app.fastThinkSeconds * 1000
          : AI_THINK_MS);
    }

    /* Rendering */
    function getNodePos(r, c) {
      return {
        x: BOARD_LEFT + c * CELL_SIZE,
        y: BOARD_TOP + r * CELL_SIZE
      };
    }

    function drawBoard(g) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (let r1 = 0; r1 < BOARD_SIZE; r1++) {
        for (let c1 = 0; c1 < BOARD_SIZE; c1++) {
          for (let r2 = 0; r2 < BOARD_SIZE; r2++) {
            for (let c2 = 0; c2 < BOARD_SIZE; c2++) {
              if (
                isConnected(r1, c1, r2, c2) &&
                (r1 < r2 || (r1 === r2 && c1 < c2))
              ) {
                const start = getNodePos(r1, c1);
                const end = getNodePos(r2, c2);
                ctx.beginPath();
                ctx.moveTo(start.x, start.y);
                ctx.lineTo(end.x, end.y);
                ctx.lineWidth = 3;
                ctx.strokeStyle =
                  c1 === c2 && r1 !== r2 ? "#2d7dff" : "#e63741";
                ctx.stroke();
              }
            }
          }
        }
      }

      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          const pos = getNodePos(r, c);
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 6, 0, Math.PI * 2);
          ctx.fillStyle = "#dce1f0";
          ctx.fill();

          ctx.beginPath();
          ctx.arc(pos.x + 18, pos.y - 18, 11, 0, Math.PI * 2);
          ctx.fillStyle = "#171d2d";
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = "#6f7a92";
          ctx.stroke();

          ctx.fillStyle = "#f3f6fc";
          ctx.font = "bold 11px Segoe UI, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(getGridNumber(r, c)), pos.x + 18, pos.y - 18);
        }
      }
    }

    function drawHints(g) {
      if (g.isGameOver || g.selectedRow === -1 || g.selectedCol === -1) return;

      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          const valid =
            g.turn === TIGER_TURN
              ? isValidTigerMove(g, g.selectedRow, g.selectedCol, r, c)
              : isValidGoatMove(g, g.selectedRow, g.selectedCol, r, c);

          if (valid) {
            const pos = getNodePos(r, c);
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, 15, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(0, 228, 48, 0.35)";
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = "#00e430";
            ctx.stroke();
          }
        }
      }
    }

    function drawPieces(g) {
      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          const piece = g.board[r][c];
          if (piece === EMPTY) continue;

          const pos = getNodePos(r, c);
          const selected =
            !g.isGameOver && r === g.selectedRow && c === g.selectedCol;

          if (piece === TIGER) {
            if (selected) {
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, 31, 0, Math.PI * 2);
              ctx.lineWidth = 3;
              ctx.strokeStyle = "#00e430";
              ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, 23, 0, Math.PI * 2);
            ctx.fillStyle = "#eba02d";
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = "#ffd700";
            ctx.stroke();

            ctx.fillStyle = "#080a11";
            ctx.font = "bold 24px Segoe UI, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            const tigerId = g.tigerIds
              ? g.tigerIds[r][c]
              : "";
            ctx.fillText(tigerId || "T", pos.x, pos.y + 1);
          } else if (piece === GOAT) {
            if (selected) {
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, 27, 0, Math.PI * 2);
              ctx.lineWidth = 3;
              ctx.strokeStyle = "#00e430";
              ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, 19, 0, Math.PI * 2);
            ctx.fillStyle = "#e1ebf5";
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = "#66bfff";
            ctx.stroke();

            ctx.fillStyle = "#0b2c59";
            ctx.font = "bold 20px Segoe UI, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            const goatId = g.goatIds
              ? g.goatIds[r][c]
              : "";
            ctx.fillText(goatId ? `G${goatId}` : "G", pos.x, pos.y + 1);
          }
        }
      }
    }

    function renderHUD() {
      const g = app.game;
      if (!g) return;

      const banner = document.getElementById("role-banner");
      const onlineMode = app.mode === ONLINE_MODE;
      document.querySelector(".app").classList.toggle("online-layout", onlineMode);
      if (onlineMode) {
        banner.textContent =
          `YOU: ${getRoleName(app.online.playerRole).toUpperCase()}  |  ` +
          `VS ${app.online.opponent ? app.online.opponent.nickname : "OPPONENT"}  |  ` +
          `${g.turn === app.online.playerRole ? "YOUR TURN" : "OPPONENT'S TURN"}`;
      } else if (app.mode === DEMO_MODE || app.mode === FAST_DEMO_MODE) {
        banner.textContent =
          `${getDemoAiName(GOAT_TURN)}: GOATS   |   ` +
          `${getDemoAiName(TIGER_TURN)}: TIGERS   |   ` +
          `${app.mode === FAST_DEMO_MODE ? "FAST MATCH" : "DEMO"}`;
      } else if (app.mode === SINGLE_PLAYER) {
        banner.textContent =
          app.playerRole === GOAT_TURN
            ? "YOU: GOATS (20)   |   COMPUTER: TIGERS (4)"
            : "YOU: TIGERS (4)   |   COMPUTER: GOATS (20)";
      } else {
        banner.textContent =
          app.playerRole === GOAT_TURN
            ? "PLAYER 1: GOATS   |   PLAYER 2: TIGERS"
            : "PLAYER 1: TIGERS   |   PLAYER 2: GOATS";
      }

      let canUndo =
        g.undoSnapshot &&
        !g.undoUsed &&
        !g.isGameOver &&
        g.turn !== g.undoSnapshot.turn;
      if (app.mode === SINGLE_PLAYER) {
        canUndo = canUndo && g.turn === app.playerRole;
      }
      if (app.mode === DEMO_MODE || app.mode === FAST_DEMO_MODE) {
        canUndo = false;
      }

      const undoButton = document.getElementById("btn-undo");
      if (onlineMode) canUndo = Boolean(app.online.match && app.online.match.canUndo);
      undoButton.disabled = !canUndo;
      document.getElementById("btn-ingame-restart").hidden = onlineMode;
      undoButton.title = canUndo
        ? "Reverse the opponent's last move once"
        : "Undo is available once after the opponent's turn";

      const sidebar = document.getElementById("online-sidebar");
      sidebar.hidden = !onlineMode;
      if (onlineMode && app.online.match) {
        document.getElementById("online-match-opponent").textContent =
          `${app.online.opponent.nickname} · ${app.online.match.connected ? "Connected" : "Waiting to reconnect"}`;
        document.getElementById("online-match-coins").textContent =
          app.online.player ? app.online.player.coins : "—";
        document.getElementById("online-opponent-coins").textContent =
          app.online.opponentWallet ? app.online.opponentWallet.coins : "—";

        const isMyTurn =
          !g.isGameOver &&
          !app.online.pending &&
          g.turn === app.online.playerRole;
        const canAffordLifeline =
          app.online.player &&
          app.online.player.coins >= LIFELINE_COST + MIN_MATCH_COINS;
        const lifelines = app.online.match.lifelines || {};
        const goatButton = document.getElementById("btn-goat-revive");
        const tigerButton = document.getElementById("btn-tiger-teleport");
        goatButton.hidden = app.online.playerRole !== GOAT_TURN;
        tigerButton.hidden = app.online.playerRole !== TIGER_TURN;
        goatButton.disabled = !(
          isMyTurn &&
          canAffordLifeline &&
          g.goatsCaptured > 0 &&
          !lifelines.goatReviveUsed
        );
        tigerButton.disabled = !(
          isMyTurn &&
          canAffordLifeline &&
          !lifelines.tigerTeleportUsed
        );

        const feed = document.getElementById("online-match-feed");
        feed.replaceChildren();
        for (const entry of (app.online.match.history || []).slice(-30)) {
          const item = document.createElement("li");
          item.textContent = entry;
          feed.appendChild(item);
        }
        document.getElementById("lifeline-hint").textContent =
          app.online.lifelineMode
            ? app.online.lifelineMode === "goat-revive"
              ? "Click an empty board node to revive your captured Goat."
              : "Select your Tiger, then click any empty node."
            : `Each lifeline is 100 coins and can be used once per match.`;
      }

      document.getElementById("status-main").textContent = g.statusMessage;
      document.getElementById("status-hint").textContent =
        g.goatsRemaining > 0
          ? "Grid: 1–25 • Tigers: A–D • Goats: G1–G20 • Tigers may jump over adjacent Goats"
          : "Grid: 1–25 • Tigers: A–D • Goats: G1–G20 • All Goats placed";

      document.getElementById("stat-placed").textContent =
        `GOATS PLACED: ${g.goatsPlaced}`;
      document.getElementById("stat-remaining").textContent =
        `TO PLACE: ${g.goatsRemaining}`;
      document.getElementById("stat-captured").textContent =
        `CAPTURED: ${g.goatsCaptured} / ${GOATS_TO_WIN}`;

      const historyDetails = document.getElementById("match-history");
      historyDetails.hidden =
        !g.isGameOver ||
        (app.mode !== DEMO_MODE &&
          app.mode !== FAST_DEMO_MODE &&
          app.mode !== ONLINE_MODE);
      if (!historyDetails.hidden) {
        const historyList = document.getElementById("match-history-list");
        historyList.replaceChildren();
        for (const entry of app.matchHistory) {
          const item = document.createElement("li");
          item.textContent = entry.text;
          historyList.appendChild(item);
        }
      }

      const modal = document.getElementById("gameover-modal");
      const onlineRematch = document.getElementById("btn-online-rematch");
      const onlineLobby = document.getElementById("btn-online-lobby");
      const onlineQuit = document.getElementById("btn-online-quit");
      const localPlayAgain = document.getElementById("btn-play-again");
      const menuButton = document.getElementById("btn-overlay-menu");
      onlineRematch.hidden =
        !onlineMode ||
        !g.isGameOver ||
        app.online.match.rematchAllowed === false ||
        app.online.match.opponentLeft === true;
      onlineRematch.disabled = app.online.rematchRequested;
      onlineRematch.textContent = app.online.rematchRequested
        ? "WAITING FOR OPPONENT"
        : "PLAY AGAIN";
      onlineLobby.hidden = !onlineMode || !g.isGameOver;
      onlineQuit.hidden = !onlineMode || !g.isGameOver;
      localPlayAgain.hidden = onlineMode;
      menuButton.hidden = onlineMode;
      if (g.isGameOver) {
        const titleEl = document.getElementById("winner-title");
        if (onlineMode) {
          if (!app.online.match.winnerRole) {
            titleEl.textContent = "MATCH DRAW";
          } else {
            const outcome =
              app.online.match.winnerRole === app.online.playerRole
                ? "YOU WIN"
                : "YOU LOSE";
            titleEl.textContent =
              `${outcome} · ${getRoleName(app.online.match.winnerRole).toUpperCase()}`;
          }
        } else if (app.mode === DEMO_MODE || app.mode === FAST_DEMO_MODE) {
          const winningRole = g.winnerTitle.startsWith("GOATS")
            ? GOAT_TURN
            : TIGER_TURN;
          titleEl.textContent =
            `${getDemoAiName(winningRole)} ` +
            `(${getRoleName(winningRole).toUpperCase()}) WIN!`;
        } else {
          titleEl.textContent = g.winnerTitle;
        }
        titleEl.style.color = g.winnerTitle.startsWith("TIGERS")
          ? "#eba02d"
          : "#66bfff";
        document.getElementById("winner-reason").textContent = g.statusMessage;
        modal.classList.add("show");
      } else {
        modal.classList.remove("show");
      }
    }

    function renderAll() {
      drawBoard(app.game);
      if (app.game) {
        drawHints(app.game);
        drawPieces(app.game);
      }
      renderHUD();
    }

    function showScreen(screenName) {
      clearAiTimer();
      document.getElementById("gameover-modal").classList.remove("show");
      app.screen = screenName;
      Object.keys(screens).forEach(key => {
        screens[key].classList.toggle("active", key === screenName);
      });
    }

    function startNewGame() {
      app.demoAiMoves = {
        [GOAT_TURN]: null,
        [TIGER_TURN]: null
      };
      app.demoRetryMove = null;
      app.demoRetryMessage = "";
      app.game = createInitialGame();
      if (app.mode === DEMO_MODE || app.mode === FAST_DEMO_MODE) {
        app.demoAiOneRole =
          Math.random() < 0.5 ? GOAT_TURN : TIGER_TURN;
        app.game.statusMessage =
          `${app.mode === FAST_DEMO_MODE ? "Fast match" : "Demo mode"}: ` +
          `${getDemoAiName(GOAT_TURN)} (Goats) vs ` +
          `${getDemoAiName(TIGER_TURN)} (Tigers).`;
      } else if (app.mode === SINGLE_PLAYER) {
        app.game.statusMessage =
          app.playerRole === GOAT_TURN
            ? "Your role: Goats. Place a Goat!"
            : "Your role: Tigers. Goats move first!";
      } else {
        app.game.statusMessage =
          app.playerRole === GOAT_TURN
            ? "Player 1: Goats. Place a Goat!"
            : "Player 1: Tigers. Goats move first!";
      }
      resetMatchHistory(app.game);
      document.getElementById("match-history").open = false;
      showScreen("GAMEPLAY");
      renderAll();
      scheduleComputerTurnIfNeeded();
    }

    function getClickedNode(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const x = (clientX - rect.left) * scaleX;
      const y = (clientY - rect.top) * scaleY;

      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          const pos = getNodePos(r, c);
          const dx = x - pos.x;
          const dy = y - pos.y;
          if (dx * dx + dy * dy <= CLICK_RADIUS * CLICK_RADIUS) {
            return { row: r, col: c };
          }
        }
      }
      return null;
    }

    canvas.addEventListener("click", e => {
      if (app.screen !== "GAMEPLAY" || !app.game || app.game.isGameOver) return;
      if (app.mode === ONLINE_MODE) {
        handleOnlineBoardClick(e);
        return;
      }
      if (isComputerTurn()) return;

      const g = app.game;
      const node = getClickedNode(e.clientX, e.clientY);

      if (!node) {
        if (g.selectedRow !== -1) {
          g.selectedRow = -1;
          g.selectedCol = -1;
          g.statusMessage = "Selection cleared.";
          renderAll();
        }
        return;
      }

      const { row, col } = node;

      if (g.turn === GOAT_TURN) {
        if (g.goatsRemaining > 0) {
          if (!isPositionEmpty(g, row, col)) {
            g.statusMessage = "Position already occupied!";
          } else {
            const movingTurn = g.turn;
            const capturesBefore = g.goatsCaptured;
            const move = {
              fromRow: -1,
              fromCol: -1,
              toRow: row,
              toCol: col
            };
            applyMoveWithUndo(g, move);
            recordMatchMove(g, move, movingTurn, capturesBefore);
            g.statusMessage = "Tiger turn: Select a Tiger!";
            checkGameOver(g, movingTurn);
          }
          renderAll();
          scheduleComputerTurnIfNeeded();
          return;
        }

        if (g.board[row][col] === GOAT) {
          if (g.selectedRow === row && g.selectedCol === col) {
            g.selectedRow = -1;
            g.selectedCol = -1;
            g.statusMessage = "Goat deselected.";
          } else {
            g.selectedRow = row;
            g.selectedCol = col;
            g.statusMessage = "Goat selected: Click a green spot!";
          }
          renderAll();
          return;
        }

        if (g.selectedRow !== -1) {
          if (isValidGoatMove(g, g.selectedRow, g.selectedCol, row, col)) {
            const movingTurn = g.turn;
            const capturesBefore = g.goatsCaptured;
            const move = {
              fromRow: g.selectedRow,
              fromCol: g.selectedCol,
              toRow: row,
              toCol: col
            };
            applyMoveWithUndo(g, move);
            recordMatchMove(g, move, movingTurn, capturesBefore);
            g.selectedRow = -1;
            g.selectedCol = -1;
            g.statusMessage = "Tiger turn: Select a Tiger!";
            checkGameOver(g, movingTurn);
            renderAll();
            scheduleComputerTurnIfNeeded();
          } else {
            g.statusMessage = "Invalid Goat move!";
            renderAll();
          }
        } else {
          g.statusMessage = "Select a Goat first!";
          renderAll();
        }
        return;
      }

      if (g.turn === TIGER_TURN) {
        if (g.board[row][col] === TIGER) {
          if (g.selectedRow === row && g.selectedCol === col) {
            g.selectedRow = -1;
            g.selectedCol = -1;
            g.statusMessage = "Tiger deselected.";
          } else {
            g.selectedRow = row;
            g.selectedCol = col;
            g.statusMessage = "Tiger selected: Click a green spot!";
          }
          renderAll();
          return;
        }

        if (g.selectedRow !== -1) {
          if (isValidTigerMove(g, g.selectedRow, g.selectedCol, row, col)) {
            const movingTurn = g.turn;
            const capturesBefore = g.goatsCaptured;
            const move = {
              fromRow: g.selectedRow,
              fromCol: g.selectedCol,
              toRow: row,
              toCol: col
            };
            applyMoveWithUndo(g, move);
            recordMatchMove(g, move, movingTurn, capturesBefore);
            g.selectedRow = -1;
            g.selectedCol = -1;
            g.statusMessage =
              g.goatsRemaining > 0
                ? "Goat turn: Place another Goat!"
                : "Goat turn: Select a Goat!";
            checkGameOver(g, movingTurn);
            renderAll();
            scheduleComputerTurnIfNeeded();
          } else {
            g.statusMessage = "Invalid Tiger move!";
            renderAll();
          }
        } else {
          g.statusMessage = "Select a Tiger first!";
          renderAll();
        }
      }
    });

    /* Navigation Buttons */
    document.getElementById("btn-start").addEventListener("click", () => {
      showScreen("MODE_SELECTION");
    });

    document.getElementById("btn-mode-back").addEventListener("click", () => {
      showScreen("MAIN_MENU");
    });

    document.getElementById("btn-single").addEventListener("click", () => {
      app.mode = SINGLE_PLAYER;
      document.getElementById("role-subtitle").textContent =
        "The computer plays the other side";
      showScreen("ROLE_SELECTION");
    });

    document.getElementById("btn-two").addEventListener("click", () => {
      app.mode = TWO_PLAYER;
      document.getElementById("role-subtitle").textContent =
        "Player 1 picks a side; Player 2 plays the other";
      showScreen("ROLE_SELECTION");
    });

    document.getElementById("btn-demo").addEventListener("click", () => {
      app.mode = DEMO_MODE;
      startNewGame();
    });

    document.getElementById("btn-fast-demo").addEventListener("click", () => {
      const thinkTimeInput = document.getElementById("fast-think-time");
      const thinkSeconds = Number(thinkTimeInput.value);
      if (
        !thinkTimeInput.checkValidity() ||
        !Number.isFinite(thinkSeconds) ||
        thinkSeconds < MIN_FAST_THINK_SECONDS ||
        thinkSeconds > MAX_FAST_THINK_SECONDS
      ) {
        thinkTimeInput.reportValidity();
        return;
      }

      app.fastThinkSeconds = thinkSeconds;
      app.mode = FAST_DEMO_MODE;
      startNewGame();
    });

    document.getElementById("btn-online").addEventListener("click", () => {
      const savedProfile = readSavedProfile();
      document.getElementById("online-nickname").value =
        savedProfile && savedProfile.player ? savedProfile.player.nickname : "";
      document.getElementById("online-profile-note").textContent =
        savedProfile
          ? "Your guest wallet is saved on this device."
          : "New guest profiles start with 100 virtual coins.";
      showScreen("ONLINE_PROFILE");
    });

    document.getElementById("btn-profile-back").addEventListener("click", () => {
      showScreen("MODE_SELECTION");
    });

    document.getElementById("btn-online-continue").addEventListener("click", () => {
      continueOnlineProfile();
    });

    document.getElementById("btn-lobby-back").addEventListener("click", () => {
      leaveOnlineRoom(false);
    });

    document.getElementById("btn-global-search").addEventListener("click", () => {
      if (app.online.socket && app.online.socket.connected) {
        app.online.socket.emit("global:search");
        document.getElementById("online-wait-title").textContent =
          "SEARCHING GLOBALLY";
        setOnlineMessage("Finding an opponent. Roles will be assigned randomly.");
        document.getElementById("friend-code-card").hidden = true;
        showScreen("ONLINE_WAIT");
      }
    });

    document.getElementById("btn-friend-host").addEventListener("click", () => {
      if (app.online.socket && app.online.socket.connected) {
        app.online.socket.emit("friend:host", {
          role: document.getElementById("host-role").value
        });
      }
    });

    document.getElementById("btn-friend-join").addEventListener("click", () => {
      if (app.online.socket && app.online.socket.connected) {
        app.online.socket.emit("friend:join", {
          code: document.getElementById("join-code").value,
          role: document.getElementById("join-role").value
        });
      }
    });

    document.getElementById("btn-online-cancel").addEventListener("click", () => {
      if (!app.online.socket) return;
      if (app.online.friendCode) {
        app.online.socket.emit("match:leave");
        app.online.friendCode = "";
      } else {
        app.online.socket.emit("global:cancel");
      }
    });

    document.getElementById("btn-copy-code").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(app.online.friendCode);
        setOnlineMessage("Friend code copied. Send it to your opponent.");
      } catch {
        setOnlineMessage(
          `Copy this code and send it to your friend: ${app.online.friendCode}`
        );
      }
    });

    document.getElementById("btn-role-back").addEventListener("click", () => {
      showScreen("MODE_SELECTION");
    });

    document.getElementById("btn-role-goat").addEventListener("click", () => {
      app.playerRole = GOAT_TURN;
      startNewGame();
    });

    document.getElementById("btn-role-tiger").addEventListener("click", () => {
      app.playerRole = TIGER_TURN;
      startNewGame();
    });

    document.getElementById("btn-ingame-menu").addEventListener("click", () => {
      if (app.mode === ONLINE_MODE) {
        if (
          app.game &&
          !app.game.isGameOver &&
          !confirm("Leaving now forfeits this online match. Continue?")
        ) {
          return;
        }
        leaveOnlineRoom(false);
        return;
      }
      showScreen("MAIN_MENU");
    });

    document.getElementById("btn-ingame-restart").addEventListener("click", () => {
      startNewGame();
    });

    document.getElementById("btn-undo").addEventListener("click", () => {
      if (app.mode === ONLINE_MODE) {
        if (app.online.socket && !app.online.pending) {
          app.online.pending = true;
          app.online.socket.emit("match:undo");
          renderAll();
        }
        return;
      }
      if (!undoLastMove()) return;
      renderAll();
      scheduleComputerTurnIfNeeded();
    });

    document.getElementById("btn-play-again").addEventListener("click", () => {
      startNewGame();
    });

    document.getElementById("btn-overlay-menu").addEventListener("click", () => {
      if (app.mode === ONLINE_MODE) {
        leaveOnlineRoom(false);
        return;
      }
      showScreen("MAIN_MENU");
    });

    document.getElementById("btn-online-rematch").addEventListener("click", () => {
      if (!app.online.socket || app.online.rematchRequested) return;
      app.online.rematchRequested = true;
      app.online.socket.emit("match:rematch");
      renderAll();
    });

    document.getElementById("btn-online-lobby").addEventListener("click", () => {
      leaveOnlineRoom(true);
    });

    document.getElementById("btn-online-quit").addEventListener("click", () => {
      leaveOnlineRoom(false);
    });

    document.getElementById("btn-goat-revive").addEventListener("click", () => {
      if (app.online.pending) return;
      app.online.lifelineMode = "goat-revive";
      app.game.statusMessage =
        "Goat revive selected (100 coins). Choose an empty node.";
      renderAll();
    });

    document.getElementById("btn-tiger-teleport").addEventListener("click", () => {
      if (app.online.pending) return;
      app.online.lifelineMode = "tiger-teleport";
      app.game.selectedRow = -1;
      app.game.selectedCol = -1;
      app.game.statusMessage =
        "Tiger teleport selected (100 coins). Select a Tiger, then an empty node.";
      renderAll();
    });
