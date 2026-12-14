const BOARD_SIZE = 5;
    const TOTAL_GOATS = 20;
    const GOATS_TO_WIN = 5;

    const EMPTY = 0;
    const GOAT = 1;
    const TIGER = 2;

    const GOAT_TURN = "GOAT_TURN";
    const TIGER_TURN = "TIGER_TURN";

    const SINGLE_PLAYER = "SINGLE_PLAYER";
    const TWO_PLAYER = "TWO_PLAYER";
    const DEMO_MODE = "DEMO_MODE";
    const FAST_DEMO_MODE = "FAST_DEMO_MODE";
    const ONLINE_MODE = "ONLINE_MODE";

    const AI_SEARCH_DEPTH = 4;
    const FAST_SEARCH_DEPTH = 4;
    const FAST_SEARCH_MAX_NODES = 300;
    const AI_THINK_MS = 450;
    const DEMO_AI_THINK_MS = 1000;
    const MIN_FAST_THINK_SECONDS = 0.0000001;
    const MAX_FAST_THINK_SECONDS = 5;

    const SCORE_INFINITY = 1000000;
    const SCORE_WIN = 100000;
    const SCORE_PER_CAPTURE = 1000;
    const DEMO_BLUNDER_THRESHOLD = SCORE_PER_CAPTURE;
    const SCORE_PER_TIGER_MOVE = 12;
    const SCORE_CENTER_CONTROL = 15;

    const BOARD_LEFT = 180;
    const BOARD_TOP = 38;
    const CELL_SIZE = 115;
    const CLICK_RADIUS = 22;

    const DIRS = [
      [-1, -1], [-1, 0], [-1, 1],
      [0, -1],           [0, 1],
      [1, -1],  [1, 0],  [1, 1]
    ];

    const app = {
      screen: "MAIN_MENU",
      mode: SINGLE_PLAYER,
      playerRole: GOAT_TURN,
      demoAiOneRole: GOAT_TURN,
      demoAiMoves: {
        [GOAT_TURN]: null,
        [TIGER_TURN]: null
      },
      demoRetryMove: null,
      demoRetryMessage: "",
      fastThinkSeconds: MIN_FAST_THINK_SECONDS,
      matchHistory: [],
      positionCounts: Object.create(null),
      online: {
        token: "",
        player: null,
        socket: null,
        match: null,
        pending: false,
        lifelineMode: "",
        rematchRequested: false
      },
      aiTimer: null,
      game: null
    };

    function createInitialGame() {
      const board = Array.from({ length: BOARD_SIZE }, () =>
        Array(BOARD_SIZE).fill(EMPTY)
      );
      const tigerIds = Array.from({ length: BOARD_SIZE }, () =>
        Array(BOARD_SIZE).fill("")
      );
      const goatIds = Array.from({ length: BOARD_SIZE }, () =>
        Array(BOARD_SIZE).fill("")
      );
      board[0][0] = TIGER;
      board[0][4] = TIGER;
      board[4][0] = TIGER;
      board[4][4] = TIGER;
      tigerIds[0][0] = "A";
      tigerIds[0][4] = "B";
      tigerIds[4][0] = "C";
      tigerIds[4][4] = "D";

      return {
        board,
        tigerIds,
        goatIds,
        goatsPlaced: 0,
        goatsRemaining: TOTAL_GOATS,
        goatsCaptured: 0,
        selectedRow: -1,
        selectedCol: -1,
        turn: GOAT_TURN,
        isGameOver: false,
        winnerTitle: "",
        statusMessage: "Goat turn: Place a Goat!",
        undoSnapshot: null,
        undoUsed: false
      };
    }

    function cloneGame(g) {
      return {
        board: g.board.map(row => [...row]),
        tigerIds: g.tigerIds ? g.tigerIds.map(row => [...row]) : null,
        goatIds: g.goatIds ? g.goatIds.map(row => [...row]) : null,
        goatsPlaced: g.goatsPlaced,
        goatsRemaining: g.goatsRemaining,
        goatsCaptured: g.goatsCaptured,
        selectedRow: g.selectedRow,
        selectedCol: g.selectedCol,
        turn: g.turn,
        isGameOver: g.isGameOver,
        winnerTitle: g.winnerTitle,
        statusMessage: g.statusMessage,
        undoSnapshot: null,
        undoUsed: g.undoUsed === true
      };
    }

    function getPositionKey(game) {
      return [
        game.board.map(row => row.join("")).join(""),
        game.turn,
        game.goatsRemaining,
        game.goatsCaptured
      ].join("|");
    }

    function getGridNumber(r, c) {
      return r * BOARD_SIZE + c + 1;
    }

    function resetMatchHistory(game) {
      app.matchHistory = [];
      app.positionCounts = Object.create(null);
      app.positionCounts[getPositionKey(game)] = 1;
    }

    function recordMatchMove(game, move, turn, capturesBefore) {
      const positionKey = getPositionKey(game);
      const moveNumber = app.matchHistory.length + 1;
      const actor =
        app.mode === DEMO_MODE || app.mode === FAST_DEMO_MODE
          ? `${getDemoAiName(turn)} (${getRoleName(turn)})`
          : getRoleName(turn);
      const moveDescription =
        move.fromRow === -1
          ? `placed a Goat at #${getGridNumber(move.toRow, move.toCol)}`
          : `moved from #${getGridNumber(move.fromRow, move.fromCol)} ` +
            `to #${getGridNumber(move.toRow, move.toCol)}`;
      const captureDescription =
        game.goatsCaptured > capturesBefore ? " and captured a Goat" : "";

      app.matchHistory.push({
        positionKey,
        text: `${moveNumber}. ${actor} ${moveDescription}${captureDescription}.`
      });
      app.positionCounts[positionKey] =
        (app.positionCounts[positionKey] || 0) + 1;
    }

    function removeLatestMatchMoves(count) {
      while (count > 0 && app.matchHistory.length > 0) {
        const [lastMove] = app.matchHistory.splice(-1, 1);
        const occurrences = app.positionCounts[lastMove.positionKey] || 0;
        if (occurrences <= 1) {
          delete app.positionCounts[lastMove.positionKey];
        } else {
          app.positionCounts[lastMove.positionKey] = occurrences - 1;
        }
        count--;
      }
    }

    function isValidPos(r, c) {
      return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
    }

    function isConnected(r1, c1, r2, c2) {
      const dr = Math.abs(r2 - r1);
      const dc = Math.abs(c2 - c1);

      if (dr + dc === 1) return true;
      if (dr !== 1 || dc !== 1) return false;

      if (r1 === c1 && r2 === c2) return true;
      if (r1 + c1 === 4 && r2 + c2 === 4) return true;
      if (r1 + c1 === 2 && r2 + c2 === 2) return true;
      if (c1 - r1 === 2 && c2 - r2 === 2) return true;
      if (c1 - r1 === -2 && c2 - r2 === -2) return true;
      if (r1 + c1 === 6 && r2 + c2 === 6) return true;

      return false;
    }

    function isPositionEmpty(game, r, c) {
      return isValidPos(r, c) && game.board[r][c] === EMPTY;
    }

    function isValidGoatMove(game, fromR, fromC, toR, toC) {
      if (!isValidPos(fromR, fromC) || !isValidPos(toR, toC)) return false;
      if (game.board[fromR][fromC] !== GOAT) return false;
      if (!isPositionEmpty(game, toR, toC)) return false;
      return isConnected(fromR, fromC, toR, toC);
    }

    function isValidTigerMove(game, fromR, fromC, toR, toC) {
      if (!isValidPos(fromR, fromC) || !isValidPos(toR, toC)) return false;
      if (game.board[fromR][fromC] !== TIGER) return false;
      if (!isPositionEmpty(game, toR, toC)) return false;

      const rowDist = toR - fromR;
      const colDist = toC - fromC;
      const absR = Math.abs(rowDist);
      const absC = Math.abs(colDist);

      if (absR <= 1 && absC <= 1 && isConnected(fromR, fromC, toR, toC)) {
        return true;
      }

      if (
        absR > 2 ||
        absC > 2 ||
        (rowDist !== 0 && colDist !== 0 && absR !== absC)
      ) {
        return false;
      }

      const midR = fromR + Math.trunc(rowDist / 2);
      const midC = fromC + Math.trunc(colDist / 2);

      return (
        game.board[midR][midC] === GOAT &&
        isConnected(fromR, fromC, midR, midC) &&
        isConnected(midR, midC, toR, toC)
      );
    }

    function generateMoves(game, side) {
      const moves = [];

      if (side === GOAT_TURN && game.goatsRemaining > 0) {
        for (let r = 0; r < BOARD_SIZE; r++) {
          for (let c = 0; c < BOARD_SIZE; c++) {
            if (isPositionEmpty(game, r, c)) {
              moves.push({ fromRow: -1, fromCol: -1, toRow: r, toCol: c });
            }
          }
        }
        return moves;
      }

      const piece = side === GOAT_TURN ? GOAT : TIGER;
      const maxStep = side === GOAT_TURN ? 1 : 2;

      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          if (game.board[r][c] !== piece) continue;

          for (const [dr, dc] of DIRS) {
            for (let step = 1; step <= maxStep; step++) {
              const tr = r + dr * step;
              const tc = c + dc * step;
              const valid =
                side === GOAT_TURN
                  ? isValidGoatMove(game, r, c, tr, tc)
                  : isValidTigerMove(game, r, c, tr, tc);

              if (valid) {
                moves.push({ fromRow: r, fromCol: c, toRow: tr, toCol: tc });
              }
            }
          }
        }
      }

      return moves;
    }

    function captureUndoSnapshot(game) {
      game.undoSnapshot = cloneGame(game);
      game.undoSnapshot.undoSnapshot = null;
      game.undoUsed = false;
    }

    function applyMoveWithUndo(game, move) {
      captureUndoSnapshot(game);
      applyMove(game, move);
    }

    function undoLastMove() {
      const g = app.game;
      if (!g || !g.undoSnapshot || g.undoUsed || g.isGameOver) return false;
      if (g.turn === g.undoSnapshot.turn) return false;

      removeLatestMatchMoves(1);
      const restored = cloneGame(g.undoSnapshot);
      g.board = restored.board;
      g.tigerIds = restored.tigerIds;
      g.goatIds = restored.goatIds;
      g.goatsPlaced = restored.goatsPlaced;
      g.goatsRemaining = restored.goatsRemaining;
      g.goatsCaptured = restored.goatsCaptured;
      g.turn = restored.turn;
      g.selectedRow = -1;
      g.selectedCol = -1;
      g.isGameOver = false;
      g.winnerTitle = "";
      g.undoSnapshot = null;
      g.undoUsed = true;
      g.statusMessage =
        g.turn === GOAT_TURN
          ? "Move reversed. Goat turn!"
          : "Move reversed. Tiger turn!";
      return true;
    }

    function applyMove(game, move) {
      if (move.fromRow === -1) {
        game.board[move.toRow][move.toCol] = GOAT;
        if (game.goatIds) {
          game.goatIds[move.toRow][move.toCol] =
            String(game.goatsPlaced + 1);
        }
        game.goatsPlaced++;
        game.goatsRemaining--;
        game.turn = TIGER_TURN;
        return;
      }

      const piece = game.board[move.fromRow][move.fromCol];
      if (piece === TIGER) {
        const tigerId = game.tigerIds
          ? game.tigerIds[move.fromRow][move.fromCol]
          : "";
        const rowDist = move.toRow - move.fromRow;
        const colDist = move.toCol - move.fromCol;
        if (Math.abs(rowDist) === 2 || Math.abs(colDist) === 2) {
          const midR = move.fromRow + Math.trunc(rowDist / 2);
          const midC = move.fromCol + Math.trunc(colDist / 2);
          game.board[midR][midC] = EMPTY;
          if (game.goatIds) game.goatIds[midR][midC] = "";
          game.goatsCaptured++;
        }
        game.board[move.toRow][move.toCol] = TIGER;
        game.board[move.fromRow][move.fromCol] = EMPTY;
        if (game.tigerIds) {
          game.tigerIds[move.toRow][move.toCol] = tigerId;
          game.tigerIds[move.fromRow][move.fromCol] = "";
        }
        game.turn = GOAT_TURN;
        return;
      }

      game.board[move.toRow][move.toCol] = GOAT;
      game.board[move.fromRow][move.fromCol] = EMPTY;
      if (game.goatIds) {
        const goatId = game.goatIds[move.fromRow][move.fromCol];
        game.goatIds[move.toRow][move.toCol] = goatId;
        game.goatIds[move.fromRow][move.fromCol] = "";
      }
      game.turn = TIGER_TURN;
    }

    function checkGameOver(game, lastMovedTurn = null) {
      if (game.goatsCaptured >= GOATS_TO_WIN) {
        game.isGameOver = true;
        game.winnerTitle = "TIGERS WIN!";
        game.statusMessage = "5 Goats have been captured!";
        return;
      }

      const legalMoves = generateMoves(game, game.turn);
      if (legalMoves.length === 0) {
        game.isGameOver = true;
        if (game.turn === TIGER_TURN) {
          game.winnerTitle = "GOATS WIN!";
          game.statusMessage = "All Tigers are completely trapped!";
        } else {
          game.winnerTitle = "TIGERS WIN!";
          game.statusMessage = "Goats have no legal moves left!";
        }
      }

      if (
        !game.isGameOver &&
        lastMovedTurn &&
        app.positionCounts[getPositionKey(game)] >= 10
      ) {
        game.isGameOver = true;
        game.winnerTitle =
          lastMovedTurn === GOAT_TURN ? "GOATS WIN!" : "TIGERS WIN!";
        game.statusMessage =
          `${getRoleName(lastMovedTurn)} win: the same position occurred 10 times.`;
      }
    }

    /* AI Engine (Negamax + Alpha-Beta) */
    function evaluateForTigers(game, tigerMoves = null, goatMoves = null) {
      if (game.goatsCaptured >= GOATS_TO_WIN) {
        return SCORE_WIN;
      }

      tigerMoves = tigerMoves || generateMoves(game, TIGER_TURN);
      if (tigerMoves.length === 0) {
        return -SCORE_WIN;
      }

      const tigerCaptures = tigerMoves.filter(
        move =>
          Math.abs(move.toRow - move.fromRow) === 2 ||
          Math.abs(move.toCol - move.fromCol) === 2
      ).length;
      let centerControl = 0;
      for (let r = 1; r <= 3; r++) {
        for (let c = 1; c <= 3; c++) {
          if (game.board[r][c] === TIGER) {
            centerControl += SCORE_CENTER_CONTROL;
            if (r === 2 && c === 2) {
              centerControl += SCORE_CENTER_CONTROL;
            }
          }
        }
      }

      let safeTigerSteps = 0;
      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          if (game.board[r][c] !== TIGER) continue;
          for (const [dr, dc] of DIRS) {
            const toRow = r + dr;
            const toCol = c + dc;
            if (
              isValidPos(toRow, toCol) &&
              isConnected(r, c, toRow, toCol) &&
              isPositionEmpty(game, toRow, toCol)
            ) {
              safeTigerSteps++;
            }
          }
        }
      }

      const goatMobility =
        game.goatsRemaining === 0
          ? (goatMoves || generateMoves(game, GOAT_TURN)).length
          : 0;
      const trappedTigerPenalty =
        tigerMoves.length < 3 ? (3 - tigerMoves.length) * 55 : 0;

      return game.goatsCaptured * 1200 +
        tigerMoves.length * 22 +
        safeTigerSteps * 10 +
        tigerCaptures * 180 +
        centerControl -
        trappedTigerPenalty -
        goatMobility * 2;
    }

    function negamax(game, depth, alpha, beta) {
      if (game.goatsCaptured >= GOATS_TO_WIN) {
        const winScore = SCORE_WIN + depth;
        return game.turn === TIGER_TURN ? winScore : -winScore;
      }

      const moves = generateMoves(game, game.turn);
      if (moves.length === 0) {
        return -SCORE_WIN - depth;
      }

      if (depth === 0) {
        const evalScore = evaluateForTigers(game);
        return game.turn === TIGER_TURN ? evalScore : -evalScore;
      }

      let best = -SCORE_INFINITY;
      for (let i = 0; i < moves.length; i++) {
        const next = cloneGame(game);
        applyMove(next, moves[i]);
        const score = -negamax(next, depth - 1, -beta, -alpha);
        if (score > best) best = score;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }

      return best;
    }

    function movesAreEqual(first, second) {
      return (
        first.fromRow === second.fromRow &&
        first.fromCol === second.fromCol &&
        first.toRow === second.toRow &&
        first.toCol === second.toCol
      );
    }

    function chooseComputerMove(game, excludedMove = null) {
      let moves = generateMoves(game, game.turn);
      if (moves.length === 0) return null;
      if (excludedMove) {
        const alternatives = moves.filter(
          move => !movesAreEqual(move, excludedMove)
        );
        if (alternatives.length > 0) moves = alternatives;
      }

      let bestScore = -SCORE_INFINITY;
      let tiedMoves = [];

      for (let i = 0; i < moves.length; i++) {
        const next = cloneGame(game);
        applyMove(next, moves[i]);
        const alpha = i === 0 ? -SCORE_INFINITY : bestScore - 1;
        const score = -negamax(
          next,
          AI_SEARCH_DEPTH - 1,
          -SCORE_INFINITY,
          -alpha
        );

        if (score > bestScore) {
          bestScore = score;
          tiedMoves = [moves[i]];
        } else if (score === bestScore) {
          tiedMoves.push(moves[i]);
        }
      }

      return {
        move: tiedMoves[Math.floor(Math.random() * tiedMoves.length)],
        score: bestScore
      };
    }

    function chooseFastComputerMove(game) {
      const moves = generateMoves(game, game.turn);
      if (moves.length === 0) return null;

      const cache = new Map();
      const state = { nodes: 0, nodeLimitReached: false };
      const maximizing = game.turn === TIGER_TURN;
      let bestMove = null;
      let bestScore = maximizing ? -SCORE_INFINITY : SCORE_INFINITY;
      moves.sort((first, second) => fastMovePriority(second) - fastMovePriority(first));

      for (let depth = 1; depth <= FAST_SEARCH_DEPTH; depth++) {
        let iterationMove = null;
        let iterationBestMoves = [];
        let iterationScore = maximizing ? -SCORE_INFINITY : SCORE_INFINITY;
        let alpha = -SCORE_INFINITY;
        let beta = SCORE_INFINITY;

        for (const move of moves) {
          const next = cloneGame(game);
          applyMove(next, move);
          const score = searchFastPosition(
            next,
            depth - 1,
            alpha,
            beta,
            cache,
            state
          );
          const isBetter = maximizing
            ? score > iterationScore
            : score < iterationScore;

          if (isBetter || !iterationMove) {
            iterationScore = score;
            iterationMove = move;
            iterationBestMoves = [move];
          } else if (score === iterationScore) {
            iterationBestMoves.push(move);
          }
          if (maximizing) {
            alpha = Math.max(alpha, iterationScore);
          } else {
            beta = Math.min(beta, iterationScore);
          }
          if (state.nodeLimitReached || alpha >= beta) break;
        }

        if (iterationMove && !state.nodeLimitReached) {
          bestMove =
            iterationBestMoves[
              Math.floor(Math.random() * iterationBestMoves.length)
            ];
          bestScore = iterationScore;
        }
        if (state.nodeLimitReached) break;
        if (
          (maximizing && bestScore >= SCORE_WIN) ||
          (!maximizing && bestScore <= -SCORE_WIN)
        ) {
          break;
        }
      }

      return bestMove || moves[Math.floor(Math.random() * moves.length)];
    }

    function fastMovePriority(move) {
      if (move.fromRow >= 0 && (
        Math.abs(move.toRow - move.fromRow) === 2 ||
        Math.abs(move.toCol - move.fromCol) === 2
      )) {
        return 100;
      }
      const centerDistance =
        Math.abs(move.toRow - 2) + Math.abs(move.toCol - 2);
      return 10 - centerDistance;
    }

    function searchFastPosition(game, depth, alpha, beta, cache, state) {
      state.nodes++;
      if (state.nodes >= FAST_SEARCH_MAX_NODES) {
        state.nodeLimitReached = true;
        return evaluateForTigers(game);
      }

      if (game.goatsCaptured >= GOATS_TO_WIN) return SCORE_WIN + depth;
      const moves = generateMoves(game, game.turn);
      const tigerMoves =
        game.turn === TIGER_TURN ? moves : generateMoves(game, TIGER_TURN);
      if (tigerMoves.length === 0) {
        return -SCORE_WIN - depth;
      }
      if (moves.length === 0) {
        return game.turn === GOAT_TURN ? SCORE_WIN + depth : -SCORE_WIN - depth;
      }
      if (depth <= 0) {
        return evaluateForTigers(
          game,
          tigerMoves,
          game.turn === GOAT_TURN ? moves : null
        );
      }

      const key = `${getPositionKey(game)}|${depth}`;
      if (cache.has(key)) return cache.get(key);

      moves.sort((first, second) => fastMovePriority(second) - fastMovePriority(first));

      const maximizing = game.turn === TIGER_TURN;
      let best = maximizing ? -SCORE_INFINITY : SCORE_INFINITY;
      let cutOff = false;
      for (const move of moves) {
        const next = cloneGame(game);
        applyMove(next, move);
        const score = searchFastPosition(
          next,
          depth - 1,
          alpha,
          beta,
          cache,
          state
        );
        best = maximizing ? Math.max(best, score) : Math.min(best, score);
        if (maximizing) {
          alpha = Math.max(alpha, best);
        } else {
          beta = Math.min(beta, best);
        }
        if (state.nodeLimitReached) break;
        if (alpha >= beta) {
          cutOff = true;
          break;
        }
      }

      if (!state.nodeLimitReached && !cutOff) cache.set(key, best);
      return best;
    }

    function isComputerTurn() {
      return (
        app.screen === "GAMEPLAY" &&
        app.game &&
        !app.game.isGameOver &&
        (app.mode === DEMO_MODE ||
          app.mode === FAST_DEMO_MODE ||
          (app.mode === SINGLE_PLAYER && app.game.turn !== app.playerRole))
      );
    }

    function getDemoAiName(turn) {
      return turn === app.demoAiOneRole ? "AI 1" : "AI 2";
    }

    function getRoleName(turn) {
      return turn === GOAT_TURN ? "Goats" : "Tigers";
    }

    function isDemoBlunder(game, previousAiMove, turn) {
      const hasAlternativeMove = generateMoves(
        previousAiMove.positionBefore,
        turn
      ).some(move => !movesAreEqual(move, previousAiMove.move));
      if (!hasAlternativeMove) return false;

      // Reevaluate the remaining search horizon after the opponent responds.
      const currentScore = negamax(
        game,
        previousAiMove.searchDepth - 2,
        -SCORE_INFINITY,
        SCORE_INFINITY
      );
      return currentScore <= previousAiMove.score - DEMO_BLUNDER_THRESHOLD;
    }
