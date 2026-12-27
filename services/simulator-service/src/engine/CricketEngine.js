'use strict';

const { constants, cricketMath } = require('@krikbuzz/shared');

const DEFAULT_SQUADS = {
  teamA: {
    name: process.env.SIMULATOR_TEAM_A_NAME || 'Mumbai Strikers',
    shortName: process.env.SIMULATOR_TEAM_A_SHORT || 'MST',
    color: '#0ea5e9',
    players: [
      'Aarav Sharma', 'Rohan Verma', 'Kabir Nair', 'Dev Patel', 'Vihaan Rao',
      'Karan Mehta', 'Arjun Iyer', 'Siddharth Joshi', 'Nikhil Kapoor', 'Ritesh Kulkarni', 'Varun Deshmukh',
    ],
  },
  teamB: {
    name: process.env.SIMULATOR_TEAM_B_NAME || 'Bengaluru Titans',
    shortName: process.env.SIMULATOR_TEAM_B_SHORT || 'BLT',
    color: '#ef4444',
    players: [
      'Pranav Reddy', 'Aditya Hegde', 'Vikram Menon', 'Harsh Gupta', 'Yash Sharma',
      'Manish Gowda', 'Tanmay Bhat', 'Kunal Malhotra', 'Deepak Rao', 'Akash Shetty', 'Surya Krishnan',
    ],
  },
};

const DISMISSAL_TYPES = ['caught', 'bowled', 'lbw', 'run out', 'stumped'];

/**
 * Pick an outcome using weighted random probabilities.
 */
function pickWeightedOutcome(probabilities, rng = Math.random) {
  const entries = Object.entries(probabilities).filter(([, w]) => w > 0);
  const totalWeight = entries.reduce((sum, [, w]) => sum + w, 0);
  if (totalWeight <= 0) return 'dot';

  let threshold = rng() * totalWeight;
  for (const [outcome, weight] of entries) {
    threshold -= weight;
    if (threshold <= 0) return outcome;
  }
  return entries[entries.length - 1][0];
}

function createInitialInnings(inningsNumber, battingTeamObj, bowlingTeamObj) {
  const battingOrder = battingTeamObj.players.map((name, idx) => ({
    playerId: `${battingTeamObj.shortName}_P${idx + 1}`,
    name,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    strikeRate: 0,
    isOut: false,
    dismissalText: 'not out',
  }));

  // Last 5 players are the primary bowling attack
  const bowlingOrder = bowlingTeamObj.players.slice(-5).map((name, idx) => ({
    playerId: `${bowlingTeamObj.shortName}_B${idx + 1}`,
    name,
    legalBalls: 0,
    overs: '0.0',
    maidens: 0,
    runsConceded: 0,
    wickets: 0,
    wides: 0,
    noBalls: 0,
    economy: 0,
  }));

  return {
    inningsNumber,
    battingTeam: battingTeamObj.name,
    battingShort: battingTeamObj.shortName,
    bowlingTeam: bowlingTeamObj.name,
    bowlingShort: bowlingTeamObj.shortName,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
    batting: battingOrder,
    bowling: bowlingOrder,
    fallOfWickets: [],
    partnerships: [
      {
        wicketNumber: 1,
        batter1: battingOrder[0].name,
        batter2: battingOrder[1].name,
        runs: 0,
        balls: 0,
      },
    ],
    overRuns: {},
    currentOverBowlerRuns: 0,
    strikerIndex: 0,
    nonStrikerIndex: 1,
    nextBatterIndex: 2,
    currentBowlerIndex: 0,
    recentBalls: [],
    isCompleted: false,
  };
}

class CricketEngine {
  constructor(options = {}) {
    this.matchId = options.matchId || 'demo-live-001';
    this.oversLimit = Number(options.oversLimit) || 20;
    this.probabilities = {
      ...constants.DEFAULT_SIMULATOR_PROBABILITIES,
      ...(options.probabilities || {}),
    };
    this.teamA = options.teamA || DEFAULT_SQUADS.teamA;
    this.teamB = options.teamB || DEFAULT_SQUADS.teamB;
    this.rng = options.rng || Math.random;
    this.reset();
  }

  reset() {
    this.sequenceNumber = 0;
    this.currentInningsNumber = 1;
    this.status = constants.MATCH_STATUS.LIVE;
    this.target = null;
    this.resultText = '';
    this.winner = null;
    this.startedAt = new Date();
    this.completedAt = null;
    this.innings = [
      createInitialInnings(1, this.teamA, this.teamB),
    ];
  }

  getCurrentInnings() {
    return this.innings[this.currentInningsNumber - 1];
  }

  setProbabilities(overrides = {}) {
    this.probabilities = { ...this.probabilities, ...overrides };
  }

  rotateStrike(inn) {
    const tmp = inn.strikerIndex;
    inn.strikerIndex = inn.nonStrikerIndex;
    inn.nonStrikerIndex = tmp;
  }

  /**
   * Simulate a single delivery (or deterministic forcedOutcome for tests).
   * Returns { ball, matchSnapshot, inningsSnapshot, isOverComplete, isInningsComplete, isMatchComplete }.
   */
  nextBall(forcedOutcome = null) {
    if (this.status === constants.MATCH_STATUS.COMPLETED) {
      return null;
    }

    const inn = this.getCurrentInnings();
    const outcome = forcedOutcome || pickWeightedOutcome(this.probabilities, this.rng);
    const striker = inn.batting[inn.strikerIndex];
    const nonStriker = inn.batting[inn.nonStrikerIndex];
    const bowler = inn.bowling[inn.currentBowlerIndex];
    const currentPartnership = inn.partnerships[inn.partnerships.length - 1];

    const overNumber = Math.floor(inn.legalBalls / 6) + 1;
    const ballInOverBefore = inn.legalBalls % 6;

    let batterRuns = 0;
    let extraRuns = 0;
    let extrasType = constants.EXTRAS_TYPE.NONE;
    let isLegal = true;
    let isFour = false;
    let isSix = false;
    let isWicket = false;
    let dismissalType = null;
    let dismissedPlayer = null;
    let label = '0';
    let description = '';

    switch (outcome) {
      case 'dot':
        batterRuns = 0;
        label = '0';
        description = `${bowler.name} to ${striker.name}, dot ball.`;
        break;
      case 'single':
        batterRuns = 1;
        label = '1';
        description = `${bowler.name} to ${striker.name}, pushed for a single.`;
        break;
      case 'double':
        batterRuns = 2;
        label = '2';
        description = `${bowler.name} to ${striker.name}, worked away for two runs.`;
        break;
      case 'triple':
        batterRuns = 3;
        label = '3';
        description = `${bowler.name} to ${striker.name}, driven into the deep for three.`;
        break;
      case 'four':
        batterRuns = 4;
        isFour = true;
        label = '4';
        description = `FOUR! ${striker.name} crunches ${bowler.name} to the boundary.`;
        break;
      case 'six':
        batterRuns = 6;
        isSix = true;
        label = '6';
        description = `SIX! ${striker.name} launches ${bowler.name} over the ropes!`;
        break;
      case 'wide':
        extraRuns = 1;
        extrasType = constants.EXTRAS_TYPE.WIDE;
        isLegal = false;
        label = 'Wd';
        description = `Wide ball from ${bowler.name}, 1 extra added.`;
        break;
      case 'no_ball':
        extraRuns = 1;
        extrasType = constants.EXTRAS_TYPE.NO_BALL;
        isLegal = false;
        label = 'Nb';
        description = `No-ball by ${bowler.name}! Free hit coming up.`;
        break;
      case 'bye':
        extraRuns = 1;
        extrasType = constants.EXTRAS_TYPE.BYE;
        isLegal = true;
        label = '1B';
        description = `1 bye taken as ${striker.name} misses.`;
        break;
      case 'leg_bye':
        extraRuns = 1;
        extrasType = constants.EXTRAS_TYPE.LEG_BYE;
        isLegal = true;
        label = '1LB';
        description = `1 leg-bye off the pad.`;
        break;
      case 'wicket':
        isWicket = true;
        isLegal = true;
        dismissalType = DISMISSAL_TYPES[Math.floor(this.rng() * DISMISSAL_TYPES.length)];
        dismissedPlayer = striker.name;
        label = 'W';
        description = `OUT! ${striker.name} is ${dismissalType} off ${bowler.name}!`;
        break;
      default:
        label = '0';
        description = `${bowler.name} to ${striker.name}, no run.`;
        break;
    }

    const totalRuns = batterRuns + extraRuns;
    this.sequenceNumber += 1;

    // Update team total & extras
    inn.runs += totalRuns;
    if (extrasType === constants.EXTRAS_TYPE.WIDE) {
      inn.extras.wides += extraRuns;
      inn.extras.total += extraRuns;
      bowler.wides += 1;
      bowler.runsConceded += extraRuns;
      inn.currentOverBowlerRuns += extraRuns;
    } else if (extrasType === constants.EXTRAS_TYPE.NO_BALL) {
      inn.extras.noBalls += extraRuns;
      inn.extras.total += extraRuns;
      bowler.noBalls += 1;
      bowler.runsConceded += extraRuns;
      inn.currentOverBowlerRuns += extraRuns;
    } else if (extrasType === constants.EXTRAS_TYPE.BYE) {
      inn.extras.byes += extraRuns;
      inn.extras.total += extraRuns;
    } else if (extrasType === constants.EXTRAS_TYPE.LEG_BYE) {
      inn.extras.legByes += extraRuns;
      inn.extras.total += extraRuns;
    } else {
      // Legal delivery scored off the bat (or dot/wicket)
      striker.runs += batterRuns;
      if (isFour) striker.fours += 1;
      if (isSix) striker.sixes += 1;
      bowler.runsConceded += batterRuns;
      inn.currentOverBowlerRuns += batterRuns;
    }

    // Track runs per over (for prediction scoring)
    const overKey = String(overNumber);
    inn.overRuns[overKey] = (inn.overRuns[overKey] || 0) + totalRuns;

    // Update partnership
    if (currentPartnership) {
      currentPartnership.runs += totalRuns;
      if (isLegal) currentPartnership.balls += 1;
    }

    // Update ball counts for legal deliveries
    let ballInOver;
    if (isLegal) {
      inn.legalBalls += 1;
      bowler.legalBalls += 1;
      if (extrasType !== constants.EXTRAS_TYPE.WIDE) {
        striker.balls += 1;
      }
      ballInOver = ballInOverBefore + 1;
    } else {
      ballInOver = ballInOverBefore;
    }

    // Update batter & bowler rates
    striker.strikeRate = cricketMath.calculateStrikeRate(striker.runs, striker.balls);
    bowler.overs = cricketMath.formatOvers(bowler.legalBalls);
    bowler.economy = cricketMath.calculateEconomy(bowler.runsConceded, bowler.legalBalls);

    // Handle wicket
    if (isWicket) {
      inn.wickets += 1;
      bowler.wickets += 1;
      striker.isOut = true;
      striker.dismissalText = `${dismissalType} b ${bowler.name}`;

      const overNotationAtWicket = cricketMath.formatOvers(inn.legalBalls);
      inn.fallOfWickets.push({
        wicketNumber: inn.wickets,
        runs: inn.runs,
        overs: overNotationAtWicket,
        batterName: striker.name,
        dismissalType,
      });

      if (inn.wickets < 10 && inn.nextBatterIndex < inn.batting.length) {
        inn.strikerIndex = inn.nextBatterIndex;
        inn.nextBatterIndex += 1;
        inn.partnerships.push({
          wicketNumber: inn.wickets + 1,
          batter1: inn.batting[inn.strikerIndex].name,
          batter2: nonStriker.name,
          runs: 0,
          balls: 0,
        });
      }
    }

    // Compute over notation and run rate
    inn.overs = cricketMath.formatOvers(inn.legalBalls);
    inn.runRate = cricketMath.calculateRunRate(inn.runs, inn.legalBalls);
    inn.recentBalls = [...inn.recentBalls.slice(-11), label];

    // Snapshot of the ball event BEFORE over-end strike rotation / bowler swap
    const ball = {
      matchId: this.matchId,
      sequenceNumber: this.sequenceNumber,
      inningsNumber: inn.inningsNumber,
      overNumber,
      ballInOver,
      overNotation: inn.overs,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      batterId: striker.playerId,
      batterName: striker.name,
      nonStrikerName: nonStriker.name,
      bowlerId: bowler.playerId,
      bowlerName: bowler.name,
      batterRuns,
      extraRuns,
      totalRuns,
      extrasType,
      isLegal,
      isFour,
      isSix,
      isWicket,
      dismissalType,
      dismissedPlayer,
      label,
      description,
      scoreAfterBall: {
        runs: inn.runs,
        wickets: inn.wickets,
        legalBalls: inn.legalBalls,
        overs: inn.overs,
        runRate: inn.runRate,
      },
      source: constants.MATCH_SOURCE.SIMULATOR,
      timestamp: new Date(),
    };

    // Strike rotation on odd runs (1, 3) for non-wicket deliveries
    if (!isWicket && totalRuns % 2 === 1 && extrasType !== constants.EXTRAS_TYPE.WIDE && extrasType !== constants.EXTRAS_TYPE.NO_BALL) {
      this.rotateStrike(inn);
    }

    // Check over completion (after 6 legal deliveries)
    const isOverComplete = isLegal && inn.legalBalls % 6 === 0;
    if (isOverComplete) {
      if (inn.currentOverBowlerRuns === 0) {
        bowler.maidens += 1;
      }
      inn.currentOverBowlerRuns = 0;
      this.rotateStrike(inn);
      // Rotate bowler so same bowler doesn't bowl consecutive overs
      inn.currentBowlerIndex = (inn.currentBowlerIndex + 1) % inn.bowling.length;
    }

    // Check innings & match completion
    const maxBalls = this.oversLimit * 6;
    let isInningsComplete = false;
    let isMatchComplete = false;

    const chasedTarget = this.currentInningsNumber === 2 && this.target !== null && inn.runs >= this.target;
    if (inn.wickets >= 10 || inn.legalBalls >= maxBalls || chasedTarget) {
      inn.isCompleted = true;
      isInningsComplete = true;

      if (this.currentInningsNumber === 1) {
        this.target = inn.runs + 1;
        this.currentInningsNumber = 2;
        this.innings.push(createInitialInnings(2, this.teamB, this.teamA));
      } else {
        isMatchComplete = true;
        this.status = constants.MATCH_STATUS.COMPLETED;
        this.completedAt = new Date();
        const firstInn = this.innings[0];
        if (inn.runs >= this.target) {
          const wicketsRemaining = 10 - inn.wickets;
          this.winner = inn.battingTeam;
          this.resultText = `${inn.battingTeam} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
        } else if (inn.runs === firstInn.runs) {
          this.winner = 'tie';
          this.resultText = 'Match Tied';
        } else {
          const runMargin = firstInn.runs - inn.runs;
          this.winner = firstInn.battingTeam;
          this.resultText = `${firstInn.battingTeam} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
        }
      }
    }

    const activeInn = this.getCurrentInnings();
    const matchSnapshot = this.buildMatchSnapshot(activeInn);
    const inningsSnapshot = this.buildInningsSnapshot(inn);

    return {
      ball,
      matchSnapshot,
      inningsSnapshot,
      completedOver: isOverComplete
        ? {
            matchId: this.matchId,
            inningsNumber: inn.inningsNumber,
            overNumber,
            actualRuns: inn.overRuns[overKey] || 0,
          }
        : null,
      isOverComplete,
      isInningsComplete,
      isMatchComplete,
    };
  }

  buildInningsSnapshot(inn) {
    return {
      matchId: this.matchId,
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: { ...inn.extras },
      batting: inn.batting.map((b) => ({ ...b })),
      bowling: inn.bowling.map((bw) => ({ ...bw })),
      fallOfWickets: inn.fallOfWickets.map((f) => ({ ...f })),
      partnerships: inn.partnerships.map((p) => ({ ...p })),
      overRuns: { ...inn.overRuns },
      isCompleted: inn.isCompleted,
    };
  }

  buildMatchSnapshot(activeInn) {
    const remainingBalls = Math.max(0, this.oversLimit * 6 - activeInn.legalBalls);
    const reqRunRate = this.target
      ? cricketMath.calculateRequiredRunRate(this.target, activeInn.runs, remainingBalls)
      : null;
    const striker = activeInn.batting[activeInn.strikerIndex];
    const nonStriker = activeInn.batting[activeInn.nonStrikerIndex];
    const bowler = activeInn.bowling[activeInn.currentBowlerIndex];

    const statusText = this.status === constants.MATCH_STATUS.COMPLETED
      ? this.resultText
      : this.target
      ? `${activeInn.battingTeam} need ${Math.max(0, this.target - activeInn.runs)} runs in ${remainingBalls} balls`
      : `Live • ${activeInn.battingShort} batting (1st Innings)`;

    return {
      matchId: this.matchId,
      source: constants.MATCH_SOURCE.SIMULATOR,
      title: `${this.teamA.name} vs ${this.teamB.name}`,
      series: 'Krikbuzz Live Demo League',
      format: 'T20',
      venue: 'Wankhede Stadium, Mumbai',
      status: this.status,
      statusText,
      teams: {
        teamA: { name: this.teamA.name, shortName: this.teamA.shortName, color: this.teamA.color, logoUrl: '' },
        teamB: { name: this.teamB.name, shortName: this.teamB.shortName, color: this.teamB.color, logoUrl: '' },
      },
      oversLimit: this.oversLimit,
      currentInnings: activeInn.inningsNumber,
      currentScore: {
        battingTeam: activeInn.battingTeam,
        bowlingTeam: activeInn.bowlingTeam,
        runs: activeInn.runs,
        wickets: activeInn.wickets,
        legalBalls: activeInn.legalBalls,
        overs: activeInn.overs,
        runRate: activeInn.runRate,
        requiredRunRate: reqRunRate,
        target: this.target,
        striker: striker ? { name: striker.name, runs: striker.runs, balls: striker.balls, fours: striker.fours, sixes: striker.sixes, strikeRate: striker.strikeRate } : null,
        nonStriker: nonStriker ? { name: nonStriker.name, runs: nonStriker.runs, balls: nonStriker.balls, fours: nonStriker.fours, sixes: nonStriker.sixes, strikeRate: nonStriker.strikeRate } : null,
        bowler: bowler ? { name: bowler.name, overs: bowler.overs, runsConceded: bowler.runsConceded, wickets: bowler.wickets, economy: bowler.economy } : null,
        recentBalls: [...activeInn.recentBalls],
      },
      inningsSummary: this.innings.map((inn) => ({
        inningsNumber: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        battingShort: inn.battingShort,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: inn.overs,
      })),
      lastSequence: this.sequenceNumber,
      ballByBallAvailable: true,
      providerName: 'simulator',
      resultText: this.resultText,
      winner: this.winner,
      featured: true,
      startedAt: this.startedAt,
      completedAt: this.completedAt,
      lastUpdatedAt: new Date(),
    };
  }
}

module.exports = { CricketEngine, pickWeightedOutcome, DEFAULT_SQUADS };

