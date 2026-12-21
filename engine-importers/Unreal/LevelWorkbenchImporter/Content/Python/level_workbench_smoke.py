import json

import unreal

import level_workbench_editor
from level_workbench_plan import read_plan


def verify(filename, folder, asset_path):
    plan = read_plan(filename)
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()
    matches = [actor for actor in actors if str(actor.get_folder_path()).startswith(folder + '/')]
    if len(matches) != len(plan.groups):
        raise RuntimeError(f'Expected {len(plan.groups)} imported actors; found {len(matches)}.')
    library = unreal.EditorAssetLibrary
    assets = []
    for actor in matches:
        if not isinstance(actor, unreal.StaticMeshActor):
            raise RuntimeError('Imported preview is not a StaticMeshActor.')
        mesh = actor.static_mesh_component.get_editor_property('static_mesh')
        if mesh is None or not isinstance(mesh, unreal.StaticMesh):
            raise RuntimeError('Imported actor does not reference a persisted StaticMesh.')
        path = library.get_path_name_for_loaded_asset(mesh)
        if not path.startswith(asset_path + '/') or not library.does_asset_exist(path):
            raise RuntimeError(f'Unexpected or missing generated mesh: {path}.')
        assets.append(path)

    by_path = {path.rsplit('/', 1)[1].split('.', 1)[0]: actor for path, actor in zip(assets, matches)}
    for index, geometry in enumerate(plan.groups.values(), 1):
        actor = next((item for name, item in by_path.items() if name.startswith(f'SM_{index:03d}_')), None)
        if actor is None:
            raise RuntimeError(f'Missing actor for planned group {index}.')
        center, extent = actor.get_actor_bounds(False)
        for axis, coordinate in enumerate(('x', 'y', 'z')):
            lower = min(position[axis] for position in geometry.vertices)
            upper = max(position[axis] for position in geometry.vertices)
            if abs(getattr(center, coordinate) - (lower + upper) / 2) > .2 or abs(getattr(extent, coordinate) - (upper - lower) / 2) > .2:
                raise RuntimeError(f'Imported mesh bounds differ from authored centimeters: {actor.get_actor_label()} / {coordinate}.')
    result = {'folder': folder, 'asset_path': asset_path, 'actors': len(matches), 'static_meshes': len(assets), 'counts': plan.counts, 'bounds_in_cm': True}
    print(json.dumps(result, ensure_ascii=False))
    return result


def run(filename):
    result = level_workbench_editor.import_whitebox(filename)
    return verify(filename, result['folder'], result['asset_path'])
