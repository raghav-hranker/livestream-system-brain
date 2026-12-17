#!/usr/bin/env node
// Vidyagram focus groups: two-student end-to-end smoke of the student API (ticket 09).
//
//   FG_TOKEN_A=<student A token> FG_TOKEN_B=<student B token> \
//     node reference/scripts/vidyagram-focus-groups-smoke.cjs <baseUrl> [--prod]
//
// <baseUrl> is the backend, with or without /api (http://localhost:4100 or http://localhost:4100/api).
// Tokens come from the environment only and are never printed. A and B must be two different student accounts,
// each with a free group slot (A: group admin of fewer than 3 and in fewer than 10 groups; B: in fewer than 10).
//
// WRITES, on the backend it is pointed at:
//   - creates one private group (A is group admin) and deletes it at the end, also after a failure;
//   - stores one finished 2-minute focus session in A's history (focus_sessions, focus_daily, focus_totals), which
//     stays: it is A's study time now;
//   - sets A's presence to focusing, then idle at the end.
// Nothing else. B's own focus data is not touched.
//
// Test environment only: refuses any host but localhost, a private IP, or one listed in FG_SMOKE_TEST_HOSTS
// (comma-separated), unless --prod is passed.
//
// Steps: A creates a private group -> B previews and joins by code -> A reports focusing, B reads the detail and sees
// A live -> A uploads the session -> A's numbers don't double (and a re-upload adds nothing) -> A removes B -> B is
// refused by id and by code -> A unbans -> B rejoins by code -> A deletes the group. One line per step, PASS/FAIL;
// stops at the first FAIL, cleans up, exits 1.

'use strict';

const args = process.argv.slice(2);
const allowProd = args.includes('--prod');
const rawBase = args.find((a) => !a.startsWith('--'));

const usage = () => {
    console.error('usage: FG_TOKEN_A=… FG_TOKEN_B=… node vidyagram-focus-groups-smoke.cjs <baseUrl> [--prod]');
    process.exit(2);
};

if (!rawBase) usage();
const tokenA = process.env.FG_TOKEN_A;
const tokenB = process.env.FG_TOKEN_B;
if (!tokenA || !tokenB) {
    console.error('FG_TOKEN_A and FG_TOKEN_B must both be set (student tokens; they are never printed).');
    process.exit(2);
}
if (tokenA === tokenB) {
    console.error('FG_TOKEN_A and FG_TOKEN_B are the same token: the smoke needs two different students.');
    process.exit(2);
}
if (typeof fetch !== 'function') {
    console.error('Needs Node 18 or later (global fetch).');
    process.exit(2);
}

let base;
try {
    const url = new URL(rawBase);
    const path = url.pathname.replace(/\/+$/, '');
    url.pathname = path.endsWith('/api') ? path : `${path}/api`;
    base = url;
} catch {
    console.error(`Not a URL: ${rawBase}`);
    process.exit(2);
}

// ---------------------------------------------------------------------------------------------------------------
// Test-environment guard

const isPrivateHost = (host) => {
    if (host === 'localhost' || host === '::1' || host === '[::1]' || host.endsWith('.localhost')) return true;
    const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
    if (!m) return false;
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
};
const testHosts = (process.env.FG_SMOKE_TEST_HOSTS || '')
    .split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const host = base.hostname.toLowerCase();
if (!isPrivateHost(host) && !testHosts.includes(host) && !allowProd) {
    console.error(`Refusing ${base.origin}: not localhost, a private IP or a host in FG_SMOKE_TEST_HOSTS.`);
    console.error('This writes a group and a focus session. Pass --prod only if you mean to run it there.');
    process.exit(2);
}
const baseUrl = base.toString().replace(/\/+$/, '');

// ---------------------------------------------------------------------------------------------------------------
// HTTP

const call = async (token, method, path, body) => {
    const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json = null;
    try {
        json = await res.json();
    } catch {
        // not JSON: json stays null
    }
    return { status: res.status, code: json && json.code, msg: json && json.msg, data: json ? json.data : null };
};

const A = (method, path, body) => call(tokenA, method, path, body);
const B = (method, path, body) => call(tokenB, method, path, body);

class StepFailure extends Error {}

/** Throws a StepFailure describing `res` unless `ok`. Never prints a token. */
const expect = (ok, what, res) => {
    if (ok) return;
    const got = res ? ` (got ${res.status}${res.code ? ` ${res.code}` : ''}${res.msg ? `: ${res.msg}` : ''})` : '';
    throw new StepFailure(`${what}${got}`);
};

let stepNo = 0;
const step = async (name, run) => {
    stepNo += 1;
    const label = `${String(stepNo).padStart(2, '0')} ${name}`;
    try {
        const note = await run();
        console.log(`PASS ${label}${note ? `: ${note}` : ''}`);
    } catch (error) {
        console.log(`FAIL ${label}: ${error instanceof StepFailure ? error.message : (error && error.stack) || error}`);
        if (error && typeof error === 'object') error.printed = true;
        throw error;
    }
};

// ---------------------------------------------------------------------------------------------------------------
// Clock helpers

/** ms since IST midnight of `d`. */
const msSinceIstMidnight = (d) => (d.getTime() + 5.5 * 3600_000) % 86_400_000;

// ---------------------------------------------------------------------------------------------------------------
// The run

const state = { groupId: null, code: null, aId: null, bId: null, deleted: false, aFocusing: false };
const memberOf = (detail, userId) => (detail && Array.isArray(detail.members) ? detail.members.find((m) => m.userId === userId) : undefined);

const run = async () => {
    console.log(`Focus groups smoke against ${base.origin}${allowProd ? ' (--prod)' : ''}`);

    await step('A creates a private group', async () => {
        const name = `Smoke ${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
        const res = await A('POST', '/focus/groups', { name, description: 'Focus groups smoke test', visibility: 'private' });
        expect(res.status === 201 && res.data && res.data.id, 'create answers 201 with Group detail', res);
        const me = res.data.members.find((m) => m.isMe);
        expect(me && me.role === 'admin', 'A is the group admin in members', res);
        expect(typeof res.data.inviteCode === 'string' && res.data.inviteCode.length === 6, 'detail carries a 6-char inviteCode', res);
        expect(res.data.bannedCount === 0, 'bannedCount is 0 for the group admin', res);
        Object.assign(state, { groupId: res.data.id, code: res.data.inviteCode, aId: me.userId });
        return `group ${state.groupId}`;
    });

    await step('B cannot see the private group by id', async () => {
        const res = await B('GET', `/focus/groups/${state.groupId}`);
        expect(res.status === 404 && res.code === 'GROUP_NOT_FOUND', 'non-member gets 404 GROUP_NOT_FOUND', res);
    });

    await step('B previews the group by code', async () => {
        const res = await B('GET', `/focus/groups/invite/${state.code.toLowerCase()}`);
        expect(res.status === 200 && res.data && res.data.id === state.groupId, 'preview (lower-case code) answers the group', res);
        expect(res.data.isBanned === false && res.data.isFull === false, 'isBanned false, isFull false', res);
        expect(!('inviteCode' in res.data) && !('members' in res.data), 'preview has no inviteCode and no members', res);
        expect(res.data.memberCount === 1, 'memberCount 1', res);
    });

    await step('B joins by code', async () => {
        const res = await B('POST', `/focus/groups/invite/${state.code}/join`);
        expect(res.status === 200 && res.data && res.data.isMember === true && res.data.role === 'member', 'join answers detail as a member', res);
        expect(res.data.memberCount === 2, 'memberCount 2', res);
        const me = res.data.members.find((m) => m.isMe);
        expect(me, 'B is in members', res);
        expect(res.data.bannedCount === null, 'bannedCount is null for a member', res);
        state.bId = me.userId;
    });

    await step('B joining again answers ALREADY_MEMBER with the detail', async () => {
        const res = await B('POST', `/focus/groups/invite/${state.code}/join`);
        expect(res.status === 409 && res.code === 'ALREADY_MEMBER' && res.data && res.data.id === state.groupId, '409 ALREADY_MEMBER carrying the detail', res);
    });

    // A focused session that started today (IST), long enough to count, short enough to stay on today.
    const now = new Date();
    const focusMs = Math.min(120_000, msSinceIstMidnight(now) - 5_000);
    if (focusMs < 61_000) {
        throw new StepFailure('Run this more than two minutes after IST midnight (the session must start today in IST).');
    }
    const startedAt = new Date(now.getTime() - focusMs);
    const sessionId = `smoke-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    const plannedSeconds = 3000;

    await step('A reports focusing', async () => {
        const res = await A('PUT', '/focus/me/presence', {
            status: 'focusing',
            sessionId,
            source: 'manual',
            strict: false,
            startedAt: startedAt.toISOString(),
            plannedSeconds,
            bankedSeconds: 0,
            segmentStartedAt: startedAt.toISOString(),
            endsAt: new Date(startedAt.getTime() + plannedSeconds * 1000).toISOString(),
            breakEndsAt: null,
            resumeEndsAt: null,
            clientTime: new Date().toISOString(),
        });
        expect(res.status === 200 && res.data && res.data.status === 'focusing', 'presence answers status focusing', res);
        state.aFocusing = true;
        return `focusedSecondsNow ${res.data.focusedSecondsNow}`;
    });

    let before;
    await step('B reads the detail and sees A live', async () => {
        const res = await B('GET', `/focus/groups/${state.groupId}`);
        expect(res.status === 200, 'detail answers 200', res);
        const a = memberOf(res.data, state.aId);
        expect(a && a.status === 'focusing' && a.session, 'A is focusing with a session', res);
        expect(res.data.liveCount >= 1, 'liveCount at least 1', res);
        expect(a.todaySeconds >= Math.floor(focusMs / 1000) - 5, "A's todaySeconds includes the running session", res);
        before = { today: a.todaySeconds, total: a.totalSeconds };
        return `liveCount ${res.data.liveCount}, A today ${a.todaySeconds}s total ${a.totalSeconds}s`;
    });

    const focusedSeconds = Math.floor(focusMs / 1000);
    const upload = {
        sessions: [{
            id: sessionId,
            startedAt: startedAt.toISOString(),
            endedAt: new Date(startedAt.getTime() + focusedSeconds * 1000).toISOString(),
            focusedSeconds,
            plannedSeconds,
            completed: false,
            strict: false,
            source: 'manual',
        }],
    };

    await step('A uploads the session', async () => {
        const res = await A('POST', '/focus/me/sessions', upload);
        expect(res.status === 200 && res.data && Array.isArray(res.data.accepted) && res.data.accepted.includes(sessionId), 'session accepted', res);
        expect(Array.isArray(res.data.rejected) && res.data.rejected.length === 0, 'nothing rejected', res);
        state.aFocusing = false; // the upload sets the matching presence idle
    });

    const checkNumbers = async (label) => {
        const res = await B('GET', `/focus/groups/${state.groupId}`);
        expect(res.status === 200, 'detail answers 200', res);
        const a = memberOf(res.data, state.aId);
        expect(a, 'A is in members', res);
        expect(a.status === 'idle', `A is idle after the upload (status ${a.status})`, res);
        // Before the upload, today = stored + the live session (which kept growing until the upload);
        // after it, today = stored + the uploaded seconds. They match within the seconds that passed.
        const drift = Math.ceil((Date.now() - now.getTime()) / 1000) + 5;
        const dToday = a.todaySeconds - before.today;
        const dTotal = a.totalSeconds - before.total;
        expect(Math.abs(dToday) <= drift && Math.abs(dTotal) <= drift,
            `${label}: today ${before.today}->${a.todaySeconds}, total ${before.total}->${a.totalSeconds} (allowed drift ${drift}s)`, res);
        return `A today ${a.todaySeconds}s total ${a.totalSeconds}s`;
    };

    await step("A's numbers don't double after the upload", () => checkNumbers('after upload'));

    await step('re-uploading the same session adds nothing', async () => {
        const res = await A('POST', '/focus/me/sessions', upload);
        expect(res.status === 200 && res.data.accepted.includes(sessionId), 'repeat answered as accepted', res);
        return checkNumbers('after re-upload');
    });

    await step('A removes B', async () => {
        const res = await A('DELETE', `/focus/groups/${state.groupId}/members/${state.bId}`);
        expect(res.status === 200, 'remove answers 200', res);
        const detail = await A('GET', `/focus/groups/${state.groupId}`);
        expect(detail.status === 200 && detail.data.memberCount === 1 && detail.data.bannedCount === 1, 'memberCount 1, bannedCount 1', detail);
        expect(!memberOf(detail.data, state.bId), 'B gone from members', detail);
    });

    await step('B is refused by id and by code', async () => {
        const byId = await B('GET', `/focus/groups/${state.groupId}`);
        expect(byId.status === 403 && byId.code === 'BANNED', 'detail answers 403 BANNED', byId);
        const preview = await B('GET', `/focus/groups/invite/${state.code}`);
        expect(preview.status === 200 && preview.data.isBanned === true, 'preview says isBanned true', preview);
        const join = await B('POST', `/focus/groups/invite/${state.code}/join`);
        expect(join.status === 403 && join.code === 'BANNED', 'join by code answers 403 BANNED', join);
    });

    await step('A sees B on the ban list', async () => {
        const res = await A('GET', `/focus/groups/${state.groupId}/bans`);
        expect(res.status === 200 && Array.isArray(res.data.bans), 'ban list answers 200', res);
        expect(res.data.bans.some((b) => b.userId === state.bId), 'B is listed', res);
        const asB = await B('GET', `/focus/groups/${state.groupId}/bans`);
        expect(asB.status === 403 || asB.status === 404, 'B cannot read the ban list', asB);
    });

    await step('A unbans B', async () => {
        const res = await A('DELETE', `/focus/groups/${state.groupId}/bans/${state.bId}`);
        expect(res.status === 200, 'unban answers 200', res);
        const again = await A('DELETE', `/focus/groups/${state.groupId}/bans/${state.bId}`);
        expect(again.status === 404 && again.code === 'NOT_BANNED', 'second unban answers 404 NOT_BANNED', again);
        const detail = await B('GET', `/focus/groups/${state.groupId}`);
        expect(detail.status === 404 && detail.code === 'GROUP_NOT_FOUND', 'unban does not add B back (private: 404)', detail);
    });

    await step('B rejoins by code', async () => {
        const res = await B('POST', `/focus/groups/invite/${state.code}/join`);
        expect(res.status === 200 && res.data.isMember === true && res.data.memberCount === 2, 'join answers detail, memberCount 2', res);
    });

    await step('A deletes the group', async () => {
        const res = await A('DELETE', `/focus/groups/${state.groupId}`);
        expect(res.status === 200, 'delete answers 200', res);
        state.deleted = true;
        const detail = await B('GET', `/focus/groups/${state.groupId}`);
        expect(detail.status === 404 && detail.code === 'GROUP_NOT_FOUND', 'B now gets 404 GROUP_NOT_FOUND', detail);
        const preview = await B('GET', `/focus/groups/invite/${state.code}`);
        expect(preview.status === 404 && preview.code === 'INVALID_CODE', 'the code is dead (404 INVALID_CODE)', preview);
    });
};

const cleanUp = async () => {
    if (state.aFocusing) {
        const res = await A('PUT', '/focus/me/presence', { status: 'idle', clientTime: new Date().toISOString() }).catch(() => null);
        console.log(`cleanup: A presence idle -> ${res ? res.status : 'no answer'}`);
    }
    if (state.groupId && !state.deleted) {
        const res = await A('DELETE', `/focus/groups/${state.groupId}`).catch(() => null);
        console.log(`cleanup: delete group ${state.groupId} -> ${res ? res.status : 'no answer'}${res && res.status !== 200 ? ' (delete it by hand or from the moderator screen)' : ''}`);
    }
};

run()
    .then(async () => {
        await cleanUp();
        console.log(`ALL PASS (${stepNo} steps)`);
    })
    .catch(async (error) => {
        if (!(error && error.printed)) console.log(`FAIL: ${(error && error.message) || error}`);
        await cleanUp();
        process.exit(1);
    });
