using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;

namespace LevelWorkbenchImporter
{
    public static class LevelWorkbenchEditorImporter
    {
        private const string AssetRoot = "Assets/LevelWorkbenchGenerated";
        private const string UndoName = "Import Level Workbench Whitebox";

        [MenuItem("Tools/Level Workbench/Import Unity Whitebox JSON...")]
        private static void OpenImport()
        {
            var filename = EditorUtility.OpenFilePanel("Import Level Workbench Unity Whitebox JSON", "", "json");
            if (string.IsNullOrEmpty(filename)) return;
            try
            {
                var root = PreviewMaterialWindow.Import(filename);
                EditorUtility.DisplayDialog("Level Workbench Import", "Created " + root.name + ". Save your scene when ready. This is a static preview; no gameplay is installed.", "OK");
            }
            catch (Exception error)
            {
                EditorUtility.DisplayDialog("Level Workbench Import Failed", error.Message, "OK");
            }
        }

        public static GameObject ImportJson(string filename) => ImportJson(filename, null, null);

        public static GameObject ImportJson(string filename, Material opaqueTemplate, Material transparentTemplate, string opaqueColorProperty = null, string transparentColorProperty = null)
        {
            if (string.IsNullOrWhiteSpace(filename)) throw new ArgumentException("Select a Unity whitebox JSON file.", nameof(filename));
            if (EditorApplication.isPlayingOrWillChangePlaymode) throw new InvalidOperationException("Exit Play Mode before importing.");
            var scene = SceneManager.GetActiveScene();
            if (!scene.IsValid() || !scene.isLoaded || PrefabStageUtility.GetCurrentPrefabStage() != null) throw new InvalidOperationException("Open a loaded scene outside Prefab Mode before importing.");
            var plan = UnityWhiteboxPlan.Read(filename);
            using var palette = new PreviewMaterialPalette(plan.Parts.Select(part => (Color)part.Color), opaqueTemplate, transparentTemplate, opaqueColorProperty, transparentColorProperty);

            var sceneNames = new HashSet<string>(scene.GetRootGameObjects().Select(item => item.name), StringComparer.OrdinalIgnoreCase);
            var title = SafeAssetName(plan.Title);
            var parentGuid = string.Empty;
            var folderGuid = string.Empty;
            var folder = string.Empty;
            Mesh mainAsset = null;
            GameObject root = null;
            var assets = new List<UnityEngine.Object>();
            try
            {
                if (!AssetDatabase.IsValidFolder(AssetRoot))
                {
                    parentGuid = AssetDatabase.CreateFolder("Assets", "LevelWorkbenchGenerated");
                    if (AssetDatabase.GUIDToAssetPath(parentGuid) != AssetRoot) throw new IOException("Could not create the Level Workbench output folder.");
                }
                string preferred;
                var index = 1;
                do
                {
                    var candidate = index == 1 ? title : title + "_" + index;
                    preferred = AssetDatabase.GenerateUniqueAssetPath(AssetRoot + "/" + candidate);
                    index++;
                } while (sceneNames.Contains("LevelWorkbench_" + Path.GetFileName(preferred)));
                folderGuid = AssetDatabase.CreateFolder(AssetRoot, Path.GetFileName(preferred));
                folder = AssetDatabase.GUIDToAssetPath(folderGuid);
                if (folder != preferred) throw new IOException("Could not reserve a unique output folder.");

                root = new GameObject("LevelWorkbench_" + Path.GetFileName(folder));
                if (root.scene != scene) SceneManager.MoveGameObjectToScene(root, scene);
                var levelParents = new Dictionary<string, Transform>(StringComparer.Ordinal);
                foreach (var floor in plan.Floors)
                {
                    var label = floor.Value.StartsWith(floor.Key, StringComparison.Ordinal) ? floor.Value : floor.Key + " - " + floor.Value;
                    levelParents.Add(floor.Key, Child(root.transform, label));
                }
                var groups = new Dictionary<(string, string), Transform>();
                var materials = new Dictionary<Color32, Material>();
                var assetPath = folder + "/Whitebox.asset";
                var editing = false;
                try
                {
                    foreach (var part in plan.Parts)
                    {
                        var mesh = part.Geometry.ToMesh(part.Name, part.Pivot);
                        assets.Add(mesh);
                        if (mainAsset == null)
                        {
                            AssetDatabase.CreateAsset(mesh, assetPath);
                            if (!AssetDatabase.Contains(mesh)) throw new IOException("Could not create the whitebox mesh asset.");
                            mainAsset = mesh;
                            AssetDatabase.StartAssetEditing();
                            editing = true;
                        }
                        else AssetDatabase.AddObjectToAsset(mesh, mainAsset);
                        if (!materials.TryGetValue(part.Color, out var material))
                        {
                            material = palette.Create(part.Color);
                            assets.Add(material);
                            AssetDatabase.AddObjectToAsset(material, mainAsset);
                            materials.Add(part.Color, material);
                        }
                        var key = (part.Floor, part.Category);
                        if (!groups.TryGetValue(key, out var group))
                        {
                            group = Child(levelParents[part.Floor], part.Category);
                            groups.Add(key, group);
                        }
                        var instance = Child(group, part.Name);
                        instance.localPosition = part.Pivot;
                        instance.gameObject.AddComponent<MeshFilter>().sharedMesh = mesh;
                        instance.gameObject.AddComponent<MeshRenderer>().sharedMaterial = material;
                    }
                }
                finally { if (editing) AssetDatabase.StopAssetEditing(); }
                EditorUtility.SetDirty(mainAsset);
                AssetDatabase.SaveAssetIfDirty(mainAsset);
                Undo.IncrementCurrentGroup();
                var undoGroup = Undo.GetCurrentGroup();
                Undo.SetCurrentGroupName(UndoName);
                Undo.RegisterCreatedObjectUndo(root, UndoName);
                Undo.CollapseUndoOperations(undoGroup);
                EditorSceneManager.MarkSceneDirty(scene);
                Selection.activeGameObject = root;
                return root;
            }
            catch
            {
                if (root != null) UnityEngine.Object.DestroyImmediate(root);
                if (mainAsset != null && AssetDatabase.Contains(mainAsset)) AssetDatabase.DeleteAsset(AssetDatabase.GetAssetPath(mainAsset));
                foreach (var asset in assets)
                    if (asset != null && !AssetDatabase.Contains(asset)) UnityEngine.Object.DestroyImmediate(asset);
                DeleteOwnEmptyFolder(folderGuid);
                DeleteOwnEmptyFolder(parentGuid);
                throw;
            }
        }

        private static string SafeAssetName(string title)
        {
            var clean = Regex.Replace(title.Normalize(), @"[^\p{L}\p{N}_-]+", "_").Trim('_', '-');
            if (clean.Length > 48) clean = clean.Substring(0, 48);
            return string.IsNullOrEmpty(clean) ? "Whitebox" : "Map_" + clean;
        }

        private static Transform Child(Transform parent, string label)
        {
            var child = new GameObject(label);
            child.transform.SetParent(parent, false);
            return child.transform;
        }

        private static void DeleteOwnEmptyFolder(string guid)
        {
            if (string.IsNullOrEmpty(guid)) return;
            var folder = AssetDatabase.GUIDToAssetPath(guid);
            if (!AssetDatabase.IsValidFolder(folder) || (folder != AssetRoot && !folder.StartsWith(AssetRoot + "/", StringComparison.Ordinal))) return;
            var absolute = Path.GetFullPath(Path.Combine(Application.dataPath, "..", folder));
            if (Directory.Exists(absolute) && !Directory.EnumerateFileSystemEntries(absolute).Any()) AssetDatabase.DeleteAsset(folder);
        }

        internal static string OwnedWhiteboxPath(Mesh mesh)
        {
            if (mesh == null || !(AssetDatabase.IsMainAsset(mesh) || AssetDatabase.IsSubAsset(mesh))) return null;
            var path = AssetDatabase.GetAssetPath(mesh);
            return Regex.IsMatch(path, "^" + Regex.Escape(AssetRoot) + @"/[^/]+/Whitebox\.asset\z") && AssetDatabase.GetMainAssetTypeAtPath(path) == typeof(Mesh) ? path : null;
        }

        public static int RepairMaterials(UnityEngine.Object[] selection, Material opaqueTemplate = null, Material transparentTemplate = null, string opaqueColorProperty = null, string transparentColorProperty = null)
        {
            using var plan = new PreviewMaterialRepair(selection, opaqueTemplate, transparentTemplate, opaqueColorProperty, transparentColorProperty);
            return plan.Apply();
        }
    }

    internal sealed class PreviewMaterialPalette : IDisposable
    {
        private const string UniversalTag = "UniversalPipeline";
        private const string HighDefinitionTag = "HDRenderPipeline";
        private const string Standard = "Standard";
        private static readonly string[] UniversalShaders = { "Universal Render Pipeline/Lit", "Universal Render Pipeline/Simple Lit", "Universal Render Pipeline/Unlit" };
        private static readonly ShaderTagId LightMode = new ShaderTagId("LightMode");
        private readonly RenderPipelineAsset pipeline = GraphicsSettings.currentRenderPipeline;
        private readonly Material pipelineDefault;
        private readonly string pipelineTag;
        private readonly string family;
        private Material opaque;
        private Material transparent;
        private string opaqueTint;
        private string transparentTint;

        internal static string ActivePipeline => GraphicsSettings.currentRenderPipeline == null ? "Built-in" : GraphicsSettings.currentRenderPipeline.name + " (" + GraphicsSettings.currentRenderPipeline.GetType().FullName + ")";
        internal string Description => ActivePipeline + "\nOpaque: " + Describe(opaque, opaqueTint) + "\nTransparent: " + Describe(transparent, transparentTint);

        internal PreviewMaterialPalette(IEnumerable<Color> colors, Material opaqueTemplate, Material transparentTemplate, string opaqueColorProperty, string transparentColorProperty)
        {
            var types = colors.Select(color => color.a < 1).Distinct().ToArray();
            pipelineDefault = pipeline == null ? null : pipeline.defaultMaterial;
            family = Family(pipeline);
            pipelineTag = family == "URP" ? UniversalTag : family == "HDRP" ? HighDefinitionTag : pipeline == null ? "" : PipelineTag(pipelineDefault);
            if (pipeline != null && family == "Custom" && string.IsNullOrEmpty(pipelineTag)) pipelineTag = Shader.globalRenderPipeline ?? "";
            try
            {
                if (types.Contains(false) || (types.Contains(true) && transparentTemplate == null)) opaque = Resolve(false, opaqueTemplate, opaqueColorProperty, out opaqueTint);
                if (types.Contains(true)) transparent = Resolve(true, transparentTemplate, transparentColorProperty, out transparentTint);
            }
            catch
            {
                Dispose();
                throw;
            }
        }

        private static string Describe(Material material, string tint) => material == null ? "not needed" : material.shader.name + " / " + tint;

        private static string Family(RenderPipelineAsset asset)
        {
            if (asset == null) return "Built-in";
            for (var type = asset.GetType(); type != null; type = type.BaseType)
            {
                if (type.FullName == "UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset") return "URP";
                if (type.FullName == "UnityEngine.Rendering.HighDefinition.HDRenderPipelineAsset") return "HDRP";
            }
            return "Custom";
        }

        private static string PipelineTag(Material material) => material == null ? "" : material.GetTag("RenderPipeline", false, "");

        private Material Resolve(bool glass, Material provided, string requestedTint, out string tint)
        {
            var purpose = glass ? "transparent" : "opaque";
            var attempts = new List<string>();
            foreach (var candidate in Candidates(glass, provided))
            {
                try
                {
                    if (glass && provided == null && !IsTransparent(candidate) && !MakeTransparent(candidate)) throw new InvalidOperationException("Not configured as transparent and no supported conversion for this shader.");
                    Validate(candidate, glass);
                    var property = requestedTint;
                    if (glass && provided == null && string.IsNullOrWhiteSpace(property) && candidate.shader == opaque.shader) property = opaqueTint;
                    tint = TintProperty(candidate, property);
                    if (tint == null) throw new InvalidOperationException("No compatible color property. Enter the template's ShaderLab Color property (for example _BaseColor).");
                    return candidate;
                }
                catch (Exception error)
                {
                    var shaderName = candidate.shader != null ? candidate.shader.name : "missing shader";
                    attempts.Add(shaderName + ": " + error.Message);
                    UnityEngine.Object.DestroyImmediate(candidate);
                }
            }
            throw new InvalidOperationException("Cannot use " + purpose + " whitebox material on " + ActivePipeline + ". " + (attempts.Count > 0 ? string.Join(" | ", attempts) : "No pipeline default or safe built-in candidate was available.")
                + " Open Tools > Level Workbench > Whitebox Material Templates... and choose a visible " + purpose + " template.");
        }

        private IEnumerable<Material> Candidates(bool glass, Material provided)
        {
            if (provided != null) { yield return new Material(provided); yield break; }
            if (glass && opaque != null) yield return new Material(opaque);
            if (!glass && pipelineDefault != null) yield return new Material(pipelineDefault);
            if (!glass && pipeline == null)
            {
                var shader = Shader.Find(Standard);
                if (shader != null) yield return new Material(shader);
            }
            if (family == "URP") foreach (var name in UniversalShaders)
            {
                var shader = Shader.Find(name);
                if (shader != null) yield return new Material(shader);
            }
        }

        private void Validate(Material material, bool glass)
        {
            var shader = material.shader;
            if (shader == null || shader.name == "Hidden/InternalErrorShader" || !shader.isSupported || ShaderUtil.ShaderHasError(shader)) throw new InvalidOperationException("Shader is missing, unsupported, or has compilation errors.");
            var tag = PipelineTag(material);
            if (pipeline == null ? tag.Length > 0 : (shader.name == Standard || (!string.IsNullOrEmpty(pipelineTag) ? tag != pipelineTag : tag == UniversalTag || tag == HighDefinitionTag)))
                throw new InvalidOperationException("Shader RenderPipeline tag '" + tag + "' does not match '" + pipelineTag + "'.");
            var passes = ColorPasses(material).ToArray();
            if (passes.Length == 0 || (family == "URP" && !passes.Any(pass => pass == "UniversalForward" || pass == "UniversalForwardOnly" || pass == "SRPDefaultUnlit"))
                || (family == "HDRP" && !passes.Any(pass => pass == "Forward" || pass == "ForwardOnly" || (!glass && pass == "GBuffer") || pass == "SRPDefaultUnlit")))
                throw new InvalidOperationException("No enabled color pass for the active pipeline was found.");
            if (family == "Custom" && pipelineDefault != null)
            {
                var defaultPasses = ColorPasses(pipelineDefault).ToArray();
                if (defaultPasses.Length > 0 && !passes.Intersect(defaultPasses, StringComparer.Ordinal).Any()) throw new InvalidOperationException("No enabled color pass matches the custom pipeline's default material.");
            }
            if (IsTransparent(material) != glass) throw new InvalidOperationException(glass ? "Template is not configured as transparent." : "Template is configured as transparent rather than opaque.");
        }

        private static IEnumerable<string> ColorPasses(Material material)
        {
            for (var index = 0; index < material.passCount; index++)
            {
                var name = material.GetPassName(index);
                var lightMode = material.shader.FindPassTagValue(index, LightMode).name;
                if (!string.IsNullOrEmpty(name) && !material.GetShaderPassEnabled(name)) continue;
                if (AuxiliaryPass(name) || AuxiliaryPass(lightMode)) continue;
                yield return string.IsNullOrEmpty(lightMode) ? "SRPDefaultUnlit" : lightMode;
            }
        }

        private static bool AuxiliaryPass(string name) => !string.IsNullOrEmpty(name) && (name.IndexOf("Shadow", StringComparison.OrdinalIgnoreCase) >= 0
            || name.IndexOf("Depth", StringComparison.OrdinalIgnoreCase) >= 0 || name.IndexOf("Motion", StringComparison.OrdinalIgnoreCase) >= 0
            || name.IndexOf("Meta", StringComparison.OrdinalIgnoreCase) >= 0 || name.IndexOf("Picking", StringComparison.OrdinalIgnoreCase) >= 0
            || name.IndexOf("Selection", StringComparison.OrdinalIgnoreCase) >= 0 || name.IndexOf("Distortion", StringComparison.OrdinalIgnoreCase) >= 0
            || name.IndexOf("RayTracing", StringComparison.OrdinalIgnoreCase) >= 0);

        private static bool IsTransparent(Material material)
        {
            if (material.renderQueue <= (int)RenderQueue.GeometryLast) return false;
            if (material.HasProperty("_Surface")) return material.GetFloat("_Surface") >= .5f;
            if (material.HasProperty("_SurfaceType")) return material.GetFloat("_SurfaceType") >= .5f;
            if (material.shader.name == Standard && material.HasProperty("_Mode")) return material.GetFloat("_Mode") >= 2f;
            return material.GetTag("RenderType", false, "") == "Transparent";
        }

        private bool MakeTransparent(Material material)
        {
            var shader = material.shader.name;
            if (family == "Built-in" && shader == Standard && material.HasProperty("_Mode"))
            {
                material.SetFloat("_Mode", 2);
                material.EnableKeyword("_ALPHABLEND_ON");
            }
            else if (family == "URP" && UniversalShaders.Contains(shader)
                && new[] { "_Surface", "_Blend", "_SrcBlend", "_DstBlend", "_ZWrite" }.All(material.HasProperty))
            {
                material.SetFloat("_Surface", 1);
                material.SetFloat("_Blend", 0);
                SetFloat(material, "_BlendModePreserveSpecular", 0);
                SetFloat(material, "_SrcBlendAlpha", (float)BlendMode.One);
                SetFloat(material, "_DstBlendAlpha", (float)BlendMode.OneMinusSrcAlpha);
                material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            }
            else return false;
            SetFloat(material, "_AlphaClip", 0);
            SetFloat(material, "_SrcBlend", (float)BlendMode.SrcAlpha);
            SetFloat(material, "_DstBlend", (float)BlendMode.OneMinusSrcAlpha);
            SetFloat(material, "_ZWrite", 0);
            SetFloat(material, "_QueueOffset", 0);
            material.DisableKeyword("_ALPHATEST_ON");
            material.DisableKeyword("_ALPHAPREMULTIPLY_ON");
            material.DisableKeyword("_ALPHAMODULATE_ON");
            material.SetOverrideTag("RenderType", "Transparent");
            material.SetShaderPassEnabled("ShadowCaster", false);
            material.renderQueue = (int)RenderQueue.Transparent;
            return true;
        }

        private static void SetFloat(Material material, string name, float value)
        {
            if (material.HasProperty(name)) material.SetFloat(name, value);
        }

        private static bool IsColor(Material material, string property)
        {
            if (string.IsNullOrEmpty(property) || material.shader == null) return false;
            var index = material.shader.FindPropertyIndex(property);
            return index >= 0 && material.shader.GetPropertyType(index) == ShaderPropertyType.Color;
        }

        internal static string TintProperty(Material material, string requested = null)
        {
            if (!string.IsNullOrWhiteSpace(requested)) return IsColor(material, requested.Trim()) ? requested.Trim() : null;
            var shader = material.shader;
            if (shader == null) return null;
            for (var index = 0; index < shader.GetPropertyCount(); index++)
                if (shader.GetPropertyType(index) == ShaderPropertyType.Color && (shader.GetPropertyFlags(index) & ShaderPropertyFlags.MainColor) != 0) return shader.GetPropertyName(index);
            if (IsColor(material, "_BaseColor")) return "_BaseColor";
            return IsColor(material, "_Color") ? "_Color" : null;
        }

        internal static Color OriginalColor(Material material, Color encoded)
        {
            var prior = material.GetTag("LevelWorkbenchTintProperty", false, "");
            var property = TintProperty(material, prior) ?? TintProperty(material);
            if (property == null || material.shader.name == "Hidden/InternalErrorShader") return encoded;
            var color = material.GetColor(property);
            return new[] { color.r, color.g, color.b, color.a }.All(value => !float.IsNaN(value) && value >= 0 && value <= 1) ? color : encoded;
        }

        internal Material Create(Color color, string name = null)
        {
            var material = new Material(color.a < 1 ? transparent : opaque) { name = name ?? "Preview_" + ColorUtility.ToHtmlStringRGBA(color) };
            var tint = color.a < 1 ? transparentTint : opaqueTint;
            material.SetColor(tint, color);
            if (tint == "_BaseColor" && family == "URP" && UniversalShaders.Contains(material.shader.name) && IsColor(material, "_Color")) material.SetColor("_Color", color);
            material.SetOverrideTag("LevelWorkbenchTintProperty", tint);
            return material;
        }

        public void Dispose()
        {
            if (opaque != null) UnityEngine.Object.DestroyImmediate(opaque);
            if (transparent != null) UnityEngine.Object.DestroyImmediate(transparent);
        }
    }

    internal sealed class PreviewMaterialRepair : IDisposable
    {
        private const string Action = "Repair Level Workbench Materials";
        private readonly List<(Material Target, Material Replacement)> replacements = new List<(Material, Material)>();
        internal int Matched { get; }
        internal int Changed => replacements.Count;
        internal string Description { get; }

        internal PreviewMaterialRepair(UnityEngine.Object[] selection, Material opaqueTemplate, Material transparentTemplate, string opaqueColorProperty, string transparentColorProperty)
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode || PrefabStageUtility.GetCurrentPrefabStage() != null) throw new InvalidOperationException("Leave Play Mode and Prefab Mode before repairing a whitebox.");
            var targets = FindTargets(selection ?? Array.Empty<UnityEngine.Object>());
            Matched = targets.Count;
            if (Matched == 0) throw new InvalidOperationException("No owned whitebox materials in this selection. Select the imported scene hierarchy, or its Whitebox.asset in Project. External/rebound materials are not repaired.");
            if ((opaqueTemplate != null && targets.ContainsKey(opaqueTemplate)) || (transparentTemplate != null && targets.ContainsKey(transparentTemplate)))
                throw new InvalidOperationException("A template is also in the repair selection. Choose a visible template outside the whitebox being repaired.");
            using var palette = new PreviewMaterialPalette(targets.Values, opaqueTemplate, transparentTemplate, opaqueColorProperty, transparentColorProperty);
            Description = palette.Description;
            try
            {
                foreach (var target in targets)
                {
                    var replacement = palette.Create(target.Value, target.Key.name);
                    replacement.hideFlags = target.Key.hideFlags;
                    if (MatchesRecipe(target.Key, replacement)) UnityEngine.Object.DestroyImmediate(replacement);
                    else replacements.Add((target.Key, replacement));
                }
            }
            catch
            {
                Dispose();
                throw;
            }
        }

        private static bool MatchesRecipe(Material current, Material expected)
        {
            var shader = expected.shader;
            if (current.shader != shader || current.renderQueue != expected.renderQueue || current.enableInstancing != expected.enableInstancing
                || current.doubleSidedGI != expected.doubleSidedGI || current.globalIlluminationFlags != expected.globalIlluminationFlags
                || !new HashSet<string>(current.shaderKeywords, StringComparer.Ordinal).SetEquals(expected.shaderKeywords)) return false;
            foreach (var tag in new[] { "RenderType", "LevelWorkbenchTintProperty" })
                if (current.GetTag(tag, false, "") != expected.GetTag(tag, false, "")) return false;
            for (var index = 0; index < expected.passCount; index++)
            {
                var pass = expected.GetPassName(index);
                if (!string.IsNullOrEmpty(pass) && current.GetShaderPassEnabled(pass) != expected.GetShaderPassEnabled(pass)) return false;
            }
            for (var index = 0; index < shader.GetPropertyCount(); index++)
            {
                var property = shader.GetPropertyName(index);
                switch (shader.GetPropertyType(index))
                {
                    case ShaderPropertyType.Color:
                        if (current.GetColor(property) != expected.GetColor(property)) return false;
                        break;
                    case ShaderPropertyType.Vector:
                        if (current.GetVector(property) != expected.GetVector(property)) return false;
                        break;
                    case ShaderPropertyType.Texture:
                        if (current.GetTexture(property) != expected.GetTexture(property) || current.GetTextureScale(property) != expected.GetTextureScale(property)
                            || current.GetTextureOffset(property) != expected.GetTextureOffset(property)) return false;
                        break;
                    case ShaderPropertyType.Int:
                        if (current.GetInteger(property) != expected.GetInteger(property)) return false;
                        break;
                    default:
                        if (!current.GetFloat(property).Equals(expected.GetFloat(property))) return false;
                        break;
                }
            }
            return true;
        }

        private static Dictionary<Material, Color> FindTargets(UnityEngine.Object[] selection)
        {
            var found = new Dictionary<Material, Color>();
            void Take(Material material, string expectedPath)
            {
                if (material == null || !AssetDatabase.IsSubAsset(material) || AssetDatabase.GetAssetPath(material) != expectedPath) return;
                if (!Regex.IsMatch(material.name, @"\APreview_[0-9a-fA-F]{8}\z") || !ColorUtility.TryParseHtmlString("#" + material.name.Substring(8), out var encoded)) return;
                if (!found.ContainsKey(material)) found.Add(material, PreviewMaterialPalette.OriginalColor(material, encoded));
            }

            foreach (var chosen in selection)
            {
                if (chosen is Mesh owned && owned != null && AssetDatabase.IsMainAsset(owned))
                {
                    var path = LevelWorkbenchEditorImporter.OwnedWhiteboxPath(owned);
                    if (path != null) foreach (var material in AssetDatabase.LoadAllAssetsAtPath(path).OfType<Material>()) Take(material, path);
                }
                else if (chosen is GameObject target && target != null && target.scene.IsValid() && !EditorUtility.IsPersistent(target))
                {
                    foreach (var renderer in target.GetComponentsInChildren<MeshRenderer>(true))
                    {
                        var filter = renderer.GetComponent<MeshFilter>();
                        var path = filter == null ? null : LevelWorkbenchEditorImporter.OwnedWhiteboxPath(filter.sharedMesh);
                        if (path != null) foreach (var material in renderer.sharedMaterials) Take(material, path);
                    }
                }
            }
            return found;
        }

        internal int Apply()
        {
            if (replacements.Count == 0) return 0;
            foreach (var replacement in replacements)
                if (replacement.Target == null || !AssetDatabase.IsOpenForEdit(replacement.Target)) throw new InvalidOperationException("A selected whitebox asset is not editable. Nothing was changed.");
            Undo.IncrementCurrentGroup();
            var group = Undo.GetCurrentGroup();
            Undo.SetCurrentGroupName(Action);
            try
            {
                Undo.RegisterCompleteObjectUndo(replacements.Select(item => (UnityEngine.Object)item.Target).ToArray(), Action);
                foreach (var replacement in replacements)
                {
                    EditorUtility.CopySerialized(replacement.Replacement, replacement.Target);
                    EditorUtility.SetDirty(replacement.Target);
                }
                Undo.CollapseUndoOperations(group);
                SceneView.RepaintAll();
                return replacements.Count;
            }
            catch
            {
                Undo.RevertAllDownToGroup(group);
                throw;
            }
        }

        public void Dispose()
        {
            foreach (var replacement in replacements)
                if (replacement.Replacement != null) UnityEngine.Object.DestroyImmediate(replacement.Replacement);
        }
    }

    internal sealed class PreviewMaterialWindow : EditorWindow
    {
        private static Material opaque;
        private static Material transparent;
        private static string opaqueTint = "";
        private static string transparentTint = "";
        private string status;
        private MessageType statusType;

        [MenuItem("Tools/Level Workbench/Whitebox Material Templates...")]
        [MenuItem("Tools/Level Workbench/Repair Selected Whitebox Materials...")]
        private static void Open() => GetWindow<PreviewMaterialWindow>("Whitebox Materials");

        internal static GameObject Import(string filename) => LevelWorkbenchEditorImporter.ImportJson(filename, opaque, transparent, opaqueTint, transparentTint);

        private void OnGUI()
        {
            EditorGUILayout.LabelField("Active render pipeline", EditorStyles.boldLabel);
            EditorGUILayout.SelectableLabel(PreviewMaterialPalette.ActivePipeline, GUILayout.Height(20));
            EditorGUILayout.HelpBox("Choose project materials you can already see rendering in this pipeline. If left blank, use the active pipeline's default when supported. These overrides also apply to new imports in this editor session; template assets are not modified.", MessageType.Info);
            opaque = (Material)EditorGUILayout.ObjectField("Opaque template", opaque, typeof(Material), false);
            opaqueTint = EditorGUILayout.TextField("Opaque color property", opaqueTint);
            transparent = (Material)EditorGUILayout.ObjectField("Transparent template", transparent, typeof(Material), false);
            transparentTint = EditorGUILayout.TextField("Transparent color property", transparentTint);
            EditorGUILayout.HelpBox("Leave color properties blank to use the shader's main color. Select the imported root or a child in Hierarchy. Selecting Whitebox.asset instead scans all its owned material subassets.", MessageType.Info);
            if (GUILayout.Button("Check Selection (No Changes)")) Run(false);
            if (GUILayout.Button("Repair Selected Whitebox Materials")) Run(true);
            if (!string.IsNullOrEmpty(status)) EditorGUILayout.HelpBox(status, statusType);
        }

        private void Run(bool repair)
        {
            try
            {
                using var plan = new PreviewMaterialRepair(Selection.objects, opaque, transparent, opaqueTint, transparentTint);
                status = $"Matched {plan.Matched} owned materials. {plan.Changed} need changes.\n{plan.Description}";
                statusType = MessageType.Info;
                if (!repair || plan.Changed == 0) return;
                if (!EditorUtility.DisplayDialog("Repair Selected Whitebox Materials", status + "\n\nThis replaces shader settings while preserving the tint and opacity. Other renderers sharing those exact materials will also change. You can Undo. Continue?", "Repair Materials", "Cancel"))
                {
                    status = "Cancelled. No changes were saved.";
                    return;
                }
                status = $"Repaired {plan.Apply()} materials in place. Save the updated assets when ready.\n{plan.Description}";
            }
            catch (Exception error)
            {
                status = error.Message;
                statusType = MessageType.Error;
            }
        }
    }
}
