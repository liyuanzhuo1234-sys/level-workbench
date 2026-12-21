import json
import re
from dataclasses import dataclass, field
from math import cos, isfinite, pi, sin
from pathlib import Path

from level_workbench_geometry import Geometry


MAX_BYTES = 32 * 1024 * 1024
EXPECTED = 'Select the Level Workbench UE structure export (AI_GUIDE_12_v1, X north/Y east/Z up in centimeters), not the Unity export or source map.'


@dataclass
class Plan:
    title: str
    floors: dict = field(default_factory=dict)
    groups: dict = field(default_factory=dict)
    counts: dict = field(default_factory=dict)


def _label(item):
    return str(item.get('actorName') or item.get('id') or item.get('name') or 'Unnamed')


def _collection(container, name, required=False):
    values = container.get(name, None if required else [])
    if not isinstance(values, list) or any(not isinstance(value, dict) for value in values):
        raise ValueError(f'Invalid UE structure collection: {name}')
    return values


def _finite(value, label):
    if isinstance(value, bool) or not isinstance(value, (float, int)) or not isfinite(value) or abs(value) > 1e9:
        raise ValueError(f'Invalid numeric field: {label}')
    return float(value)


def _vector(value, length, label):
    if not isinstance(value, list) or len(value) != length:
        raise ValueError(f'Invalid vector: {label}')
    return tuple(_finite(coordinate, label) for coordinate in value)


def _polygon(item):
    polygon = item.get('polygonCm')
    if not isinstance(polygon, list) or not 3 <= len(polygon) <= 1024:
        raise ValueError(f'Invalid polygonCm: {_label(item)}')
    return [_vector(point, 2, _label(item)) for point in polygon]


def _path_floor(item):
    path = item.get('folder')
    if isinstance(path, str):
        segments = path.split('/')
        if len(segments) >= 3 and segments[0] == 'Map':
            return segments[1]
    return None


def _axis(actual, expected):
    return isinstance(actual, str) and (actual == expected or actual.startswith(expected + ' '))


def _visible(item):
    return item.get('present') is not False and item.get('visible') is not False and item.get('active') is not False


def _tint(text, default, alpha=1.0):
    code = text if isinstance(text, str) and re.fullmatch(r'#[0-9a-fA-F]{6}', text) else default
    values = [int(code[index:index + 2], 16) / 255 for index in (1, 3, 5)]
    return tuple(value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in values) + (alpha,)


def _box(item, center_field='centerCm', size_field='sizeCm'):
    own = item.get('boxCm') if center_field == 'centerCm' and item.get('centerCm') is None else item
    if not isinstance(own, dict):
        raise ValueError(f'Invalid boxCm for {_label(item)}')
    center = _vector(own.get(center_field), 3, f'{_label(item)}/{center_field}')
    size = _vector(own.get(size_field), 3, f'{_label(item)}/{size_field}')
    if any(axis < 0 for axis in size):
        raise ValueError(f'Negative sizeCm: {_label(item)}')
    return center, size, _finite(item.get('yawDeg', 0), f'{_label(item)}/yawDeg') % 360


def build_plan(spec):
    coords = spec.get('coordinateSystem') if isinstance(spec, dict) else None
    if (not isinstance(coords, dict) or spec.get('ueSpecVersion') != 'AI_GUIDE_12_v1'
            or type(spec.get('schemaVersion')) is not int or spec['schemaVersion'] != 1 or coords.get('units') != 'cm'
            or not _axis(coords.get('forwardAxis'), '+X') or not _axis(coords.get('rightAxis'), '+Y') or not _axis(coords.get('upAxis'), '+Z')):
        raise ValueError(EXPECTED)
    plan = Plan(str(spec.get('title') or 'Whitebox'))
    plan.counts = dict(rooms=0, openings=0, cut_rooms=0, walls=0, lintels=0, closed_doors=0, open_doors=0, windows=0, objects=0, steps=0, water=0, enemies=0)
    for floor in _collection(spec, 'floors', True):
        floor_id = floor.get('id')
        if not isinstance(floor_id, str) or not floor_id or floor_id in plan.floors:
            raise ValueError('Missing or duplicate UE structure floor ID.')
        plan.floors[floor_id] = str(floor.get('name') or floor_id)
    if not plan.floors:
        raise ValueError('The UE structure has no floors.')

    def check_floor(floor_id, item):
        if not isinstance(floor_id, str) or floor_id not in plan.floors:
            raise ValueError(f'Unknown floor for {_label(item)}: {floor_id}')

    def group(floor_id, category, item):
        check_floor(floor_id, item)
        return plan.groups.setdefault((floor_id, category), Geometry())

    rooms = _collection(spec, 'rooms', True)
    openings = {}
    for room in rooms:
        floor_id, room_id = room.get('floorId'), room.get('id')
        check_floor(floor_id, room)
        if not isinstance(room_id, str) or not room_id or (floor_id, room_id) in openings:
            raise ValueError('Missing or duplicate UE structure room ID.')
        openings[floor_id, room_id] = []
    for hole in filter(_visible, _collection(spec, 'stairHoles')):
        floor_id, room_id = hole.get('floorId'), hole.get('roomId')
        if not isinstance(floor_id, str) or not isinstance(room_id, str) or (floor_id, room_id) not in openings:
            raise ValueError(f'A stair opening targets an unknown floor/room: {floor_id}/{room_id}')
        openings[floor_id, room_id].append(_polygon(hole))
        plan.counts['openings'] += 1
    for room in filter(_visible, rooms):
        floor_id = room['floorId']
        cuts = openings[floor_id, room['id']]
        top = _finite(room.get('topZCm'), 'topZCm')
        thickness = _finite(room.get('thicknessCm'), 'thicknessCm')
        if thickness <= 0:
            raise ValueError('Floor slab thickness must be positive.')
        group(floor_id, 'Rooms', room).footprint(_polygon(room), top - thickness, thickness, cuts, _tint(room.get('color'), '#e7dcc5'))
        plan.counts['rooms'] += 1
        plan.counts['cut_rooms'] += bool(cuts)

    for wall in filter(_visible, _collection(spec, 'walls')):
        data = _box(wall)
        variant = wall.get('wallType')
        if variant == 'railing':
            group(wall.get('floorId'), 'Railings', wall).rail(*data, _tint(wall.get('color'), '#6f6a60'))
        else:
            group(wall.get('floorId'), 'Walls', wall).box(*data, _tint(wall.get('color'), '#ddd2bb' if variant == 'low_wall' else '#e9e0cd'))
        plan.counts['walls'] += 1
    for lintel in filter(_visible, _collection(spec, 'lintels')):
        group(lintel.get('floorId'), 'Lintels', lintel).box(*_box(lintel), _tint(lintel.get('color'), '#e9e0cd'))
        plan.counts['lintels'] += 1
    for door in filter(_visible, _collection(spec, 'doors')):
        if door.get('initial') == 'closed':
            group(door.get('floorId'), 'Doors', door).box(*_box(door, 'leafCenterCm', 'leafSizeCm'), _tint(door.get('leafColor'), '#5c4637'))
            plan.counts['closed_doors'] += 1
        else:
            plan.counts['open_doors'] += 1
    for window in filter(_visible, _collection(spec, 'windows')):
        center, size, yaw = _box(window)
        floor_id = window.get('floorId')
        group(floor_id, 'Windows', window).box(center, size, yaw, _tint(window.get('glassColor'), '#9fc6d8', .35))
        frame = min(6, size[0] / 3, size[2] / 3)
        angle = yaw * pi / 180
        paint = _tint(window.get('frameColor'), '#55636b')
        mesh = group(floor_id, 'Window Frames', window)
        for sign in (-1, 1):
            offset = sign * (size[0] - frame) / 2
            mesh.box((center[0] + cos(angle) * offset, center[1] + sin(angle) * offset, center[2]), (frame, 16, size[2]), yaw, paint)
            mesh.box((center[0], center[1], center[2] + sign * (size[2] - frame) / 2), (size[0] - 2 * frame, 16, frame), yaw, paint)
        plan.counts['windows'] += 1
    for stair in filter(_visible, _collection(spec, 'stairs')):
        for step in filter(_visible, _collection(stair, 'steps', True)):
            floor_id = step.get('floorId') or _path_floor(step) or _path_floor(stair) or stair.get('fromFloorId')
            group(floor_id, 'Stairs', step).box(*_box(step), _tint(step.get('color'), '#c4b89f'))
            plan.counts['steps'] += 1
    for source in ('objects', 'water'):
        for item in filter(_visible, _collection(spec, source)):
            kind = item.get('kind')
            if kind == 'combat-space':
                continue
            is_water = source == 'water'
            category = 'Water' if is_water else 'Roofs' if kind == 'roof' else 'Objects'
            mesh = group(item.get('floorId'), category, item)
            paint = _tint(item.get('color'), '#6fa6a0' if is_water else '#a99a7e', .62 if is_water else 1)
            center, size, yaw = _box(item)
            if item.get('isRect') is True:
                mesh.box(center, size, yaw, paint)
            else:
                bottom = _finite(item.get('bottomZCm', center[2] - size[2] / 2), 'bottomZCm')
                height = _finite(item.get('heightCm', size[2]), 'heightCm')
                if height < 0:
                    raise ValueError(f'Negative extrusion height: {_label(item)}')
                if height > 0:
                    mesh.footprint(_polygon(item), bottom, height, [], paint)
            plan.counts[source] += 1
    for enemy in filter(_visible, _collection(spec, 'enemies')):
        base = _vector(enemy.get('bottomCm'), 3, 'bottomCm')
        radius = _finite(enemy.get('capsuleRadiusCm'), 'capsuleRadiusCm')
        height = _finite(enemy.get('capsuleHeightCm'), 'capsuleHeightCm')
        if radius <= 0 or height <= 0:
            raise ValueError(f'Invalid enemy marker: {_label(enemy)}')
        group(enemy.get('floorId'), 'Enemy Markers', enemy).marker(base, radius, height, _tint(enemy.get('color'), '#b7524b'))
        plan.counts['enemies'] += 1
    plan.groups = {key: geometry for key, geometry in plan.groups.items() if geometry.triangles}
    if not plan.groups:
        raise ValueError('The selected UE structure has no visible model geometry.')
    return plan


def read_plan(filename):
    path = Path(filename)
    if path.suffix.lower() != '.json':
        raise ValueError(EXPECTED)
    with path.open('rb') as file:
        data = file.read(MAX_BYTES + 1)
    if not 0 < len(data) <= MAX_BYTES:
        raise ValueError('UE structure JSON must be between 1 byte and 32 MB.')

    def rejected(token):
        raise ValueError(f'Non-finite JSON number: {token}')

    try:
        spec = json.loads(data.decode('utf-8-sig'), parse_constant=rejected)
    except (UnicodeError, json.JSONDecodeError) as error:
        raise ValueError(f'The selected file is not valid UTF-8 JSON: {error}') from error
    return build_plan(spec)
