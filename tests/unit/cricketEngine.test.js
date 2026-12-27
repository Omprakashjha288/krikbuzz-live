'use strict';

const { cricketMath, constants } = require('@krikbuzz/shared');
const { CricketEngine } = require('../../services/simulator-service/src/engine/CricketEngine');

describe('Cricket Engine & Cricket Math', () => {
  test('formatOvers displays cricket notation accurately', () => {
    expect(cricketMath.formatOvers(0)).toBe('0.0');
    expect(cricketMath.formatOvers(5)).toBe('0.5');
    expect(cricketMath.formatOvers(6)).toBe('1.0');
    expect(cricketMath.formatOvers(51)).toBe('8.3');
  });

  test('calculateRunRate computes runs per over accurately', () => {
    expect(cricketMath.calculateRunRate(0, 0)).toBe(0);
    expect(cricketMath.calculateRunRate(36, 24)).toBe(9);
    expect(cricketMath.calculateRunRate(50, 30)).toBe(10);
  });

  test('normal delivery updates batter runs, team runs, legal balls, and strike rotation', () => {
    const engine = new CricketEngine({ matchId: 't1', oversLimit: 2 });
    const initialStriker = engine.getCurrentInnings().batting[0].name;
    const initialNonStriker = engine.getCurrentInnings().batting[1].name;

    const r1 = engine.nextBall('single');
    expect(r1.ball.totalRuns).toBe(1);
    expect(r1.ball.batterRuns).toBe(1);
    expect(r1.ball.isLegal).toBe(true);
    expect(r1.ball.scoreAfterBall.overs).toBe('0.1');

    // Strike must have rotated on 1 run
    expect(engine.getCurrentInnings().batting[engine.getCurrentInnings().strikerIndex].name).toBe(initialNonStriker);
    expect(engine.getCurrentInnings().batting[engine.getCurrentInnings().nonStrikerIndex].name).toBe(initialStriker);

    const r2 = engine.nextBall('four');
    expect(r2.ball.batterRuns).toBe(4);
    expect(r2.ball.isFour).toBe(true);
    expect(r2.ball.scoreAfterBall.runs).toBe(5);
    expect(r2.ball.scoreAfterBall.overs).toBe('0.2');
  });

  test('wide and no-ball add extras and do NOT increment legal ball count', () => {
    const engine = new CricketEngine({ matchId: 't2', oversLimit: 2 });

    const wd = engine.nextBall('wide');
    expect(wd.ball.isLegal).toBe(false);
    expect(wd.ball.extraRuns).toBe(1);
    expect(wd.ball.batterRuns).toBe(0);
    expect(wd.ball.scoreAfterBall.legalBalls).toBe(0);
    expect(wd.ball.scoreAfterBall.overs).toBe('0.0');
    expect(wd.inningsSnapshot.extras.wides).toBe(1);

    const nb = engine.nextBall('no_ball');
    expect(nb.ball.isLegal).toBe(false);
    expect(nb.ball.extraRuns).toBe(1);
    expect(nb.ball.scoreAfterBall.legalBalls).toBe(0);
    expect(nb.ball.scoreAfterBall.runs).toBe(2);
    expect(nb.inningsSnapshot.extras.noBalls).toBe(1);
    expect(nb.ball.sequenceNumber).toBe(2);
  });

  test('byes and leg-byes count as legal balls and add extras only', () => {
    const engine = new CricketEngine({ matchId: 't3', oversLimit: 2 });
    const b = engine.nextBall('bye');
    expect(b.ball.isLegal).toBe(true);
    expect(b.ball.batterRuns).toBe(0);
    expect(b.ball.extraRuns).toBe(1);
    expect(b.inningsSnapshot.extras.byes).toBe(1);
    expect(b.ball.scoreAfterBall.overs).toBe('0.1');

    const lb = engine.nextBall('leg_bye');
    expect(lb.ball.isLegal).toBe(true);
    expect(lb.ball.batterRuns).toBe(0);
    expect(lb.inningsSnapshot.extras.legByes).toBe(1);
    expect(lb.ball.scoreAfterBall.overs).toBe('0.2');
  });

  test('wicket increments wicket count, records FOW, and brings in next batter', () => {
    const engine = new CricketEngine({ matchId: 't4', oversLimit: 2 });
    const outBatter = engine.getCurrentInnings().batting[0].name;
    const nextBatter = engine.getCurrentInnings().batting[2].name;

    const w = engine.nextBall('wicket');
    expect(w.ball.isWicket).toBe(true);
    expect(w.ball.dismissedPlayer).toBe(outBatter);
    expect(w.inningsSnapshot.wickets).toBe(1);
    expect(w.inningsSnapshot.fallOfWickets).toHaveLength(1);
    expect(engine.getCurrentInnings().batting[engine.getCurrentInnings().strikerIndex].name).toBe(nextBatter);
  });

  test('over transition occurs after 6 legal balls, rotating bowler and strike', () => {
    const engine = new CricketEngine({ matchId: 't5', oversLimit: 3 });
    const firstBowler = engine.getCurrentInnings().bowling[0].name;
    const firstStriker = engine.getCurrentInnings().batting[0].name;

    // Throw a wide in the middle; should still require 6 legal balls
    engine.nextBall('dot');
    engine.nextBall('wide');
    engine.nextBall('dot');
    engine.nextBall('dot');
    engine.nextBall('dot');
    engine.nextBall('dot');
    const last = engine.nextBall('dot');

    expect(last.isOverComplete).toBe(true);
    expect(last.ball.scoreAfterBall.overs).toBe('1.0');
    expect(last.completedOver.actualRuns).toBe(1);
    expect(engine.getCurrentInnings().bowling[engine.getCurrentInnings().currentBowlerIndex].name).not.toBe(firstBowler);
    expect(engine.getCurrentInnings().batting[engine.getCurrentInnings().strikerIndex].name).not.toBe(firstStriker);
  });

  test('innings completion transitions to 2nd innings and completes match when target chased', () => {
    const engine = new CricketEngine({ matchId: 't6', oversLimit: 1 });
    // 1st innings: 6 fours = 24 runs (target = 25)
    let res;
    for (let i = 0; i < 6; i++) {
      res = engine.nextBall('four');
    }
    expect(res.isInningsComplete).toBe(true);
    expect(res.isMatchComplete).toBe(false);
    expect(engine.currentInningsNumber).toBe(2);
    expect(engine.target).toBe(25);

    // 2nd innings: 4 sixes + 1 single = 25 runs -> chase completed!
    for (let i = 0; i < 4; i++) engine.nextBall('six');
    const winningBall = engine.nextBall('single');
    expect(winningBall.isMatchComplete).toBe(true);
    expect(engine.status).toBe(constants.MATCH_STATUS.COMPLETED);
    expect(engine.winner).toBe(engine.teamB.name);
  });
});

