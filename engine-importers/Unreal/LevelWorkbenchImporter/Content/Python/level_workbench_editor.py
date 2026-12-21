import hashlib
import re

import unreal

from level_workbench_plan import read_plan


ASSET_ROOT = '/Game/LevelWorkbenchGenerated'
MENU = 'LevelEditor.MainMenu.Tools'
MENU_ENTRY = 'LevelWorkbench.ImportWhitebox'


@unreal.uclass()
class LevelWorkbenchImportOptions(unreal.Object):
    json_file = unreal.uproperty(unreal.FilePath, meta={'DisplayName': 'UE Whitebox JSON', 'FilePathFilter': 'json'})


def _asset_name(text):
    return re.sub(r'[^A-Za-z0-9_]+', '_', str(text)).strip('_')[:48] or 'Whitebox'


def _label(text):
    return re.sub(r'[/\\:\x00-\x1f]', '_', str(text)).strip()[:96] or 'Whitebox'


def _material(tools, path, transparent):
    name = 'M_WhiteboxGlass' if transparent else 'M_WhiteboxColor'
    asset = tools.create_asset(name, path, unreal.Material, unreal.MaterialFactoryNew())
    if asset is None:
        raise RuntimeError(f'Could not create {name}.')
    return asset


def _configure_material(asset, transparent):
    library = unreal.MaterialEditingLibrary
    color = library.create_material_expression(asset, unreal.MaterialExpressionVertexColor, -300, 0)
    if color is None or not library.connect_material_property(color, '', unreal.MaterialProperty.MP_BASE_COLOR):
        raise RuntimeError('Could not connect the whitebox vertex colors.')
    asset.set_editor_property('two_sided', True)
    if transparent:
        asset.set_editor_property('blend_mode', unreal.BlendMode.BLEND_TRANSLUCENT)
        if not library.connect_material_property(color, 'A', unreal.MaterialProperty.MP_OPACITY):
            raise RuntimeError('Could not connect the whitebox glass opacity.')
    library.recompile_material(asset)


def _create_mesh(geometry, asset_path):
    lower = tuple(min(position[axis] for position in geometry.vertices) for axis in range(3))
    upper = tuple(max(position[axis] for position in geometry.vertices) for axis in range(3))
    pivot = tuple((start + end) / 2 for start, end in zip(lower, upper))
    buffers = unreal.GeometryScriptSimpleMeshBuffers(
        vertices=[unreal.Vector(*(value - origin for value, origin in zip(position, pivot))) for position in geometry.vertices],
        normals=[unreal.Vector(*normal) for normal in geometry.normals],
        uv0=[unreal.Vector2D(*point) for point in ((0, 0), (1, 0), (0, 1))] * len(geometry.triangles),
        vertex_colors=[unreal.LinearColor(*color) for color in geometry.colors],
        triangles=[unreal.IntVector(*triangle) for triangle in geometry.triangles],
    )
    dynamic = unreal.DynamicMesh()
    unreal.GeometryScript_MeshEdits.append_buffers_to_mesh(dynamic, buffers)
    options = unreal.GeometryScriptCreateNewStaticMeshAssetOptions(enable_recompute_normals=False, enable_recompute_tangents=True, enable_collision=False)
    static, outcome = unreal.GeometryScript_NewAssetUtils.create_new_static_mesh_asset_from_mesh(dynamic, asset_path, options)
    return static, outcome, unreal.Vector(*pivot)


def _destination(plan, actors, library):
    digest = hashlib.sha256(plan.title.encode('utf-8')).hexdigest()[:8]
    stem = _asset_name(plan.title) + '_' + digest
    used = {str(actor.get_folder_path()).split('/', 1)[0].casefold() for actor in actors.get_all_level_actors()}
    for index in range(1, 10000):
        key = stem if index == 1 else f'{stem}_{index}'
        folder = 'LevelWorkbench_' + key
        package = ASSET_ROOT + '/' + key
        if folder.casefold() not in used and not library.does_directory_exist(package) and not library.does_asset_exist(package):
            return package, folder
    raise RuntimeError('Could not reserve a unique Level Workbench import destination.')


def import_whitebox(filename):
    if not str(filename).strip():
        raise ValueError('Enter the path to a Level Workbench UE whitebox JSON.')
    plan = read_plan(filename)
    engine = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
    actor_editor = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if engine is None or actor_editor is None or engine.get_editor_world() is None:
        raise RuntimeError('Open a level in the Unreal Editor first.')
    if engine.get_game_world() is not None:
        raise RuntimeError('Stop Play In Editor before importing.')
    if not all(hasattr(unreal, symbol) for symbol in ('GeometryScriptSimpleMeshBuffers', 'GeometryScript_MeshEdits', 'GeometryScript_NewAssetUtils')):
        raise RuntimeError('Enable the built-in Geometry Script plugin and restart the Unreal Editor.')

    tools = unreal.AssetToolsHelpers.get_asset_tools()
    library = unreal.EditorAssetLibrary
    package, folder = _destination(plan, actor_editor, library)
    created_assets, created_actors = [], []
    materials = {}
    try:
        with unreal.ScopedEditorTransaction('Import Level Workbench Whitebox'):
            for index, ((floor_id, category), geometry) in enumerate(plan.groups.items(), 1):
                transparent = category in ('Windows', 'Water')
                if transparent not in materials:
                    material = _material(tools, package, transparent)
                    created_assets.append(library.get_path_name_for_loaded_asset(material))
                    _configure_material(material, transparent)
                    materials[transparent] = material
                asset_path = f'{package}/SM_{index:03d}_{_asset_name(floor_id)}_{_asset_name(category)}'
                if library.does_asset_exist(asset_path):
                    raise RuntimeError(f'Refusing to overwrite {asset_path}.')
                mesh, outcome, pivot = _create_mesh(geometry, asset_path)
                if mesh is not None:
                    created_assets.append(library.get_path_name_for_loaded_asset(mesh))
                if mesh is None or outcome != unreal.GeometryScriptOutcomePins.SUCCESS:
                    raise RuntimeError(f'Geometry Script could not create {asset_path}: {outcome}.')
                mesh.set_material(0, materials[transparent])
                actor = actor_editor.spawn_actor_from_object(mesh, pivot)
                if actor is None:
                    raise RuntimeError(f'Could not place {asset_path} in the current level.')
                created_actors.append(actor)
                actor.set_actor_label(f'{_label(plan.title)} - {_label(floor_id)} - {category}', mark_dirty=True)
                floor_label = plan.floors[floor_id]
                readable_floor = _label(floor_label) if floor_label.startswith(floor_id) else _label(floor_id + ' - ' + floor_label)
                actor.set_folder_path(f'{folder}/{readable_floor}/{category}')
                actor.set_actor_enable_collision(False)
        for asset_path in created_assets:
            asset = library.load_asset(asset_path)
            if asset is None or not library.save_loaded_asset(asset, only_if_is_dirty=False):
                raise RuntimeError(f'Could not save the new asset {asset_path}.')
    except Exception as error:
        cleanup_errors = []
        for actor in reversed(created_actors):
            try:
                if not actor_editor.destroy_actor(actor):
                    cleanup_errors.append('an imported actor')
            except Exception:
                cleanup_errors.append('an imported actor')
        for asset_path in reversed(created_assets):
            try:
                if asset_path.startswith(package + '/') and library.does_asset_exist(asset_path) and not library.delete_asset(asset_path):
                    cleanup_errors.append(asset_path)
            except Exception:
                cleanup_errors.append(asset_path)
        if cleanup_errors:
            raise RuntimeError(f'{error} Automatic cleanup could not remove: {", ".join(cleanup_errors)}') from error
        raise
    return {'folder': folder, 'asset_path': package, 'actors': created_actors, 'asset_paths': created_assets, 'counts': dict(plan.counts)}


def open_import_dialog():
    options = unreal.new_object(LevelWorkbenchImportOptions)
    if not unreal.EditorDialog.show_object_details_view('Import Level Workbench UE Whitebox JSON', options):
        return None
    filename = options.get_editor_property('json_file').file_path
    if not filename.strip():
        return None
    try:
        result = import_whitebox(filename)
    except Exception as error:
        unreal.EditorDialog.show_message('Level Workbench Import Failed', str(error), unreal.AppMsgType.OK)
        return None
    unreal.EditorDialog.show_message('Level Workbench Import', f"Created {len(result['actors'])} static preview actors in {result['folder']}. Save your level when ready. No gameplay is installed.", unreal.AppMsgType.OK)
    return result


def register_menu():
    menus = unreal.ToolMenus.get()
    menus.unregister_owner_by_name(MENU_ENTRY)
    menu = menus.extend_menu(MENU)
    entry = unreal.ToolMenuEntry(name=MENU_ENTRY, owner=unreal.ToolMenuOwner(name=MENU_ENTRY), type=unreal.MultiBlockType.MENU_ENTRY)
    entry.set_label('Import Level Workbench UE Whitebox JSON...')
    entry.set_tool_tip('Build a static, floor-organized preview from the UE structure export.')
    entry.set_string_command(unreal.ToolMenuStringCommandType.PYTHON, '', 'import level_workbench_editor; level_workbench_editor.open_import_dialog()')
    menu.add_menu_entry('Level Workbench', entry)
    menus.refresh_all_widgets()
