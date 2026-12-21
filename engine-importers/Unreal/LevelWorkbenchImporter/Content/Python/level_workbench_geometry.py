from math import ceil, cos, dist, hypot, pi, sin, sqrt


EPSILON = 1e-5


def subtract(first, second):
    return tuple(left - right for left, right in zip(first, second))


def dot(first, second):
    return sum(left * right for left, right in zip(first, second))


def cross2(first, second):
    return first[0] * second[1] - first[1] * second[0]


def cross3(first, second):
    return (first[1] * second[2] - first[2] * second[1],
            first[2] * second[0] - first[0] * second[2],
            first[0] * second[1] - first[1] * second[0])


def contains(point, polygon):
    inside = False
    for start, end in zip(polygon, polygon[1:] + polygon[:1]):
        if (start[1] > point[1]) != (end[1] > point[1]):
            if point[0] < start[0] + (end[0] - start[0]) * (point[1] - start[1]) / (end[1] - start[1]):
                inside = not inside
    return inside


def plan_surface(polygon, openings):
    edges = []
    for ring in [polygon, *openings]:
        for start, end in zip(ring, ring[1:] + ring[:1]):
            if dist(start, end) > EPSILON:
                edges.append((start, end))
    columns = {start[0] for start, _ in edges}
    boundary = {}

    def filled(point):
        return contains(point, polygon) and not any(contains(point, opening) for opening in openings)

    for start, end in edges:
        delta = subtract(end, start)
        length = hypot(*delta)
        factors = {0.0, 1.0}

        def add(factor):
            if EPSILON < factor * length < length - EPSILON:
                factors.add(factor)

        for other_start, other_end in edges:
            offset = subtract(other_start, start)
            other = subtract(other_end, other_start)
            cross = cross2(delta, other)
            if abs(cross) > EPSILON:
                second_factor = cross2(offset, delta) / cross
                if -EPSILON <= second_factor <= 1 + EPSILON:
                    add(cross2(offset, other) / cross)
            elif abs(cross2(delta, offset)) <= length * EPSILON:
                add(dot(offset, delta) / (length * length))
                add(dot(subtract(other_end, start), delta) / (length * length))

        def along(factor):
            return tuple(value + change * factor for value, change in zip(start, delta))

        ordered = sorted(factors)
        columns.update(along(factor)[0] for factor in ordered)
        for first, last in zip(ordered, ordered[1:]):
            span = (last - first) * length
            if span <= EPSILON:
                continue
            center_x, center_y = along((first + last) / 2)
            probe = min(0.001, span / 100) / length
            probe_x, probe_y = -delta[1] * probe, delta[0] * probe
            left = filled((center_x + probe_x, center_y + probe_y))
            right = filled((center_x - probe_x, center_y - probe_y))
            if left == right:
                continue
            section = (along(first), along(last)) if left else (along(last), along(first))
            key = tuple(tuple(round(value, 5) for value in point) for point in section)
            boundary[key] = section

    def depth(edge, location):
        start, end = edge
        return start[1] + (end[1] - start[1]) * (location - start[0]) / (end[0] - start[0])

    caps = []
    ordered = sorted(columns)
    for left, right in zip(ordered, ordered[1:]):
        if right - left <= EPSILON:
            continue
        middle = (left + right) / 2
        spans = sorted((depth(edge, middle), edge) for edge in edges if min(edge[0][0], edge[1][0]) < middle < max(edge[0][0], edge[1][0]))
        for (low, lower), (high, upper) in zip(spans, spans[1:]):
            if high - low > EPSILON and filled((middle, (low + high) / 2)):
                caps.append(((left, depth(lower, left)), (right, depth(lower, right)), (right, depth(upper, right)), (left, depth(upper, left))))
    return caps, boundary.values()


class Geometry:
    def __init__(self):
        self.vertices = []
        self.normals = []
        self.colors = []
        self.triangles = []

    def triangle(self, first, second, third, outward, color):
        normal = cross3(subtract(second, first), subtract(third, first))
        length = sqrt(dot(normal, normal))
        if length <= EPSILON:
            return
        if dot(normal, outward) < 0:
            second, third = third, second
            normal = tuple(-value for value in normal)
        start = len(self.vertices)
        self.vertices.extend((first, second, third))
        self.normals.extend([tuple(value / length for value in normal)] * 3)
        self.colors.extend([color] * 3)
        self.triangles.append((start, start + 1, start + 2))

    def quad(self, first, second, third, fourth, outward, color):
        self.triangle(first, second, third, outward, color)
        self.triangle(first, third, fourth, outward, color)

    def footprint(self, polygon, bottom, height, openings, color):
        if height <= 0:
            return
        caps, boundary = plan_surface(polygon, openings)
        if not caps and not openings:
            raise ValueError('Footprint has no filled area.')
        top = bottom + height
        for face in caps:
            self.quad(*(point + (top,) for point in face), (0.0, 0.0, 1.0), color)
            self.quad(*(point + (bottom,) for point in face), (0.0, 0.0, -1.0), color)
        for start, end in boundary:
            dx, dy = subtract(end, start)
            self.quad(start + (bottom,), end + (bottom,), end + (top,), start + (top,), (dy, -dx, 0.0), color)

    def box(self, center, size, yaw, color):
        if any(dimension <= 0 for dimension in size):
            return
        angle = yaw * pi / 180
        cosine, sine = cos(angle), sin(angle)
        hx, hy, hz = (dimension / 2 for dimension in size)

        def point(x, y, z):
            return (center[0] + x * hx * cosine - y * hy * sine, center[1] + x * hx * sine + y * hy * cosine, center[2] + z * hz)

        lower_near_left, lower_near_right = point(-1, -1, -1), point(-1, 1, -1)
        lower_far_left, lower_far_right = point(1, -1, -1), point(1, 1, -1)
        upper_near_left, upper_near_right = point(-1, -1, 1), point(-1, 1, 1)
        upper_far_left, upper_far_right = point(1, -1, 1), point(1, 1, 1)
        self.quad(lower_near_left, lower_near_right, upper_near_right, upper_near_left, (-cosine, -sine, 0), color)
        self.quad(lower_far_left, lower_far_right, upper_far_right, upper_far_left, (cosine, sine, 0), color)
        self.quad(lower_near_left, lower_far_left, upper_far_left, upper_near_left, (sine, -cosine, 0), color)
        self.quad(lower_near_right, lower_far_right, upper_far_right, upper_near_right, (-sine, cosine, 0), color)
        self.quad(upper_near_left, upper_far_left, upper_far_right, upper_near_right, (0, 0, 1), color)
        self.quad(lower_near_left, lower_far_left, lower_far_right, lower_near_right, (0, 0, -1), color)

    def rail(self, center, size, yaw, color):
        length, _, height = size
        if length <= 0 or height <= 0:
            return
        angle = yaw * pi / 180
        count = min(4096, max(2, ceil(length / 120) + 1))
        for post in range(count):
            offset = length * (post / (count - 1) - .5)
            self.box((center[0] + cos(angle) * offset, center[1] + sin(angle) * offset, center[2]), (6, 6, height), yaw, color)
        top = min(height, 6)
        self.box((center[0], center[1], center[2] + (height - top) / 2), (length, 7, top), yaw, color)
        self.box(center, (length, 4, min(height, 4)), yaw, color)

    def marker(self, center, radius, height, color):
        polygon = [(center[0] + radius * cos(side * pi / 6), center[1] + radius * sin(side * pi / 6)) for side in range(12)]
        self.footprint(polygon, center[2], height, [], color)
