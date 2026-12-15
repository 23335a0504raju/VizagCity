"""Snap a timetable feed's bus path to the OpenStreetMap road network (used by build_buses.py).

The feed's paths are a few metres off the mapped roads on average, but in places they cut across blocks, so a
bus drawn on them drives through buildings: between some of its points it runs straight for hundreds of metres.
This is a hidden-Markov-model map match. Only the feed's own points are used as fixes (not the lines between
them), each has candidate road segments nearby, and the cheapest sequence of candidates is the one that stays
close to the points while driving a plausible distance over the road network (one-way streets respected).
Where no road is near enough, the feed's own path is kept.

The result is also moved into the left-hand lane (India drives on the left) on two-way roads.
"""
import heapq
import json
import math

import numpy as np
from shapely import STRtree, points
from shapely.geometry import LineString

STEP = 20  # points closer together than this are skipped
REACH = 50  # how far from a sample a road may be
MAX_CANDIDATES = 6
LONG_GAP_ROAD = 15_000  # furthest road distance searched across a long gap, metres
SIGMA = 10.0  # expected error of the feed path, metres
BETA = 15.0  # tolerance for the road distance differing from the straight distance, metres,
BETA_PER_M = 0.15  # plus this much per metre between the two points: a long gap can hide a winding road
WRONG_WAY = 4.0  # cost factor for going against a one-way (allowed, as the tags are not always right)

# highway class -> (cost factor, metres left of the centre line on a two-way road)
CLASSES = {
    'motorway': (1.0, 3.0), 'trunk': (1.0, 3.0), 'primary': (1.0, 3.0), 'secondary': (1.0, 2.8),
    'tertiary': (1.0, 2.2), 'unclassified': (1.1, 1.6), 'residential': (1.15, 1.5),
    'living_street': (1.4, 1.2), 'service': (1.5, 1.2), 'track': (2.0, 1.0),
}


class RoadNet:
    def __init__(self, path, k, origin):
        self.k, self.origin = k, origin
        ids, xy = {}, []
        seg_a, seg_b, factor, lane, oneway, lines = [], [], [], [], [], []

        def node(g):
            key = (round(g['lat'], 7), round(g['lon'], 7))
            if key not in ids:
                ids[key] = len(xy)
                xy.append(((g['lon'] - origin[0]) * k[0], (g['lat'] - origin[1]) * k[1]))
            return ids[key]

        for e in json.load(open(path, encoding='utf-8'))['elements']:
            tags = e.get('tags', {})
            kind = tags.get('highway', '').removesuffix('_link')
            if kind not in CLASSES or not e.get('geometry'):
                continue
            way = [node(g) for g in e['geometry']]
            one = tags.get('oneway')
            if one == '-1':
                way, one = way[::-1], 'yes'
            one = one == 'yes' or (tags.get('junction') == 'roundabout' and one != 'no')
            for a, b in zip(way, way[1:]):
                if a == b:
                    continue
                seg_a.append(a)
                seg_b.append(b)
                factor.append(CLASSES[kind][0])
                lane.append(CLASSES[kind][1])
                oneway.append(one)
                lines.append(LineString([xy[a], xy[b]]))

        self.xy = np.array(xy)
        self.a, self.b = seg_a, seg_b
        self.factor, self.lane, self.oneway = factor, lane, oneway
        self.length = np.hypot(*(self.xy[seg_b] - self.xy[seg_a]).T)
        self.tree = STRtree(lines)
        self.adj = [[] for _ in xy]  # node -> (next node, cost, metres, segment)
        for s, (a, b) in enumerate(zip(seg_a, seg_b)):
            d = float(self.length[s])
            self.adj[a].append((b, d * factor[s], d, s))
            self.adj[b].append((a, d * factor[s] * (WRONG_WAY if oneway[s] else 1), d, s))
        self.searches = {}

    def search(self, start, limit):
        """Cheapest paths from a node, out to `limit` metres of cost: node -> (cost, metres, previous node, segment)."""
        found = self.searches.get(start)
        if found and found[0] >= limit:
            return found[1]
        best = {start: (0.0, 0.0, -1, -1)}
        queue = [(0.0, start)]
        while queue:
            cost, n = heapq.heappop(queue)
            if cost > best[n][0]:
                continue
            for m, c, d, s in self.adj[n]:
                total = cost + c
                if total <= limit and (m not in best or total < best[m][0]):
                    best[m] = (total, best[n][1] + d, n, s)
                    heapq.heappush(queue, (total, m))
        if len(self.searches) > 60_000:
            self.searches.clear()
        self.searches[start] = (limit, best)
        return best

    def candidates(self, p):
        """Road segments near a point: (segment, fraction along it, offset from the point)."""
        near = self.tree.query(points(p).buffer(REACH))
        out = []
        for s in near:
            a, b = self.xy[self.a[s]], self.xy[self.b[s]]
            v = b - a
            t = float(np.clip(np.dot(p - a, v) / max(np.dot(v, v), 1e-9), 0, 1))
            off = float(np.hypot(*(a + v * t - p)))
            if off <= REACH:
                out.append((int(s), t, off))
        out.sort(key=lambda c: c[2])
        return out[:MAX_CANDIDATES]

    def drive(self, c0, c1, limit):
        """From one candidate to another: (cost, metres, [(node, segment leading on from it)]) or None."""
        s0, t0, _ = c0
        s1, t1, _ = c1
        best = None
        if s0 == s1:
            d = (t1 - t0) * self.length[s0]
            # Small steps backwards are the path's own noise, not a turn round.
            back = d < -8
            cost = abs(d) * self.factor[s0] * (WRONG_WAY if back and self.oneway[s0] else 1)
            best = (cost, max(d, 0.0) if not back else -d, [])
        for end0, part0, against0 in ((self.b[s0], 1 - t0, False), (self.a[s0], t0, True)):
            head = part0 * self.length[s0]
            head_cost = head * self.factor[s0] * (WRONG_WAY if against0 and self.oneway[s0] else 1)
            if head_cost > limit:
                continue
            reached = self.search(end0, limit)
            for end1, part1, against1 in ((self.a[s1], t1, False), (self.b[s1], 1 - t1, True)):
                if end1 not in reached:
                    continue
                tail = part1 * self.length[s1]
                cost = head_cost + reached[end1][0] + tail * self.factor[s1] * (WRONG_WAY if against1 and self.oneway[s1] else 1)
                if cost <= limit and (best is None or cost < best[0]):
                    path, n = [], end1
                    while n != end0:
                        _, _, prev, seg = reached[n]
                        path.append((n, seg))
                        n = prev
                    best = (cost, head + reached[end1][1] + tail, [(end0, -1), *path[::-1]])
        return best

    def match(self, xy):
        """Match a path (N x 2, metres). Returns the new path and, per fix, (distance on the old, on the new)."""
        along_old = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
        use = [0]
        for i in range(1, len(xy) - 1):
            if along_old[i] - along_old[use[-1]] >= STEP:
                use.append(i)
        use.append(len(xy) - 1)
        at, samples = along_old[use], xy[use]
        cands = [self.candidates(p) for p in samples]

        # Viterbi. A break (no candidate, or none reachable) starts a new chain.
        chains, chain = [], []  # chain: [(sample index, costs, back pointers, driven paths)]
        for i, here in enumerate(cands):
            emit = [0.5 * (c[2] / SIGMA) ** 2 for c in here]
            if not here:
                if chain:
                    chains.append(chain)
                chain = []
                continue
            if chain:
                j, costs, _, _ = chain[-1]
                straight = float(np.hypot(*(samples[i] - samples[j])))
                # A long gap may hide a road far longer than the straight line (a hill road): look further then.
                for limit in (straight * 4 + 500, LONG_GAP_ROAD):
                    total, back, via = [], [], []
                    for c1, e in zip(here, emit):
                        pick = (math.inf, -1, None)
                        for k, c0 in enumerate(cands[j]):
                            if not math.isfinite(costs[k]):
                                continue
                            d = self.drive(c0, c1, limit)
                            if d is None:
                                continue
                            score = costs[k] + abs(d[0] - straight) / (BETA + BETA_PER_M * straight)
                            if score < pick[0]:
                                pick = (score, k, d[2])
                        total.append(pick[0] + e)
                        back.append(pick[1])
                        via.append(pick[2])
                    if any(map(math.isfinite, total)) or straight < 300:
                        break
                if any(map(math.isfinite, total)):
                    chain.append((i, total, back, via))
                    continue
                chains.append(chain)
            chain = [(i, emit, [-1] * len(here), [None] * len(here))]
        if chain:
            chains.append(chain)

        out, marks = [], []  # new vertices with their lane offsets; (old distance, vertex index)

        def add(p, lane):
            if not out or np.hypot(*(p - out[-1][0])) > 0.3:
                out.append((p, lane))

        def raw(i0, i1):
            """The feed's own path between two samples, where no road was found."""
            for i in range(i0, i1):
                add(samples[i], 0.0)
                marks.append((at[i], len(out) - 1))

        done = 0
        for chain in chains:
            if len(chain) < 2:  # a stray road near an unmapped stretch: not worth a detour onto it
                continue
            k = int(np.argmin(chain[-1][1]))
            picks = []
            for i, _, back, via in chain[::-1]:
                picks.append((i, cands[i][k], via[k]))
                k = back[k]
            raw(done, picks[-1][0])
            for i, (s, t, _), via in picks[::-1]:
                if via:
                    for n, seg in via:
                        s_lane = s if seg < 0 else seg
                        add(self.xy[n], 0.0 if self.oneway[s_lane] else self.lane[s_lane])
                a, b = self.xy[self.a[s]], self.xy[self.b[s]]
                add(a + (b - a) * t, 0.0 if self.oneway[s] else self.lane[s])
                marks.append((at[i], len(out) - 1))
                done = i + 1
        raw(done, len(samples))

        xy_out = np.array([p for p, _ in out])
        lanes = np.array([lane for _, lane in out])
        xy_out, keep = drop_spurs(xy_out)
        lanes = lanes[keep]
        index = np.cumsum(keep) - 1  # old vertex -> surviving vertex at or before it
        moved = keep_left(xy_out, lanes)
        along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(moved, axis=0).T))])
        old = np.array([d for d, _ in marks])
        new = np.array([along[max(0, index[v])] for _, v in marks])
        return moved, old, np.maximum.accumulate(new)


def drop_spurs(xy, longest=60.0):
    """Remove short out-and-back ticks (a sample that fell just past a junction). Returns the path and a mask."""
    keep = np.ones(len(xy), bool)
    stack = [0]
    for i in range(1, len(xy)):
        while len(stack) > 1:
            u = xy[stack[-1]] - xy[stack[-2]]
            v = xy[i] - xy[stack[-1]]
            lu, lv = np.hypot(*u), np.hypot(*v)
            if min(lu, lv) < longest and np.dot(u, v) < -0.95 * lu * lv:
                keep[stack.pop()] = False
            else:
                break
        stack.append(i)
    return xy[keep], keep


def keep_left(xy, lanes):
    """Offset each vertex to the left of the direction of travel by its lane offset (mitred at corners)."""
    d = np.diff(xy, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    normal = np.column_stack([-d[:, 1], d[:, 0]])
    before = np.vstack([normal[:1], normal])
    after = np.vstack([normal, normal[-1:]])
    mid = before + after
    scale = np.maximum((mid * before).sum(1), 0.6)  # caps the mitre at sharp corners
    return xy + mid / scale[:, None] * lanes[:, None]
