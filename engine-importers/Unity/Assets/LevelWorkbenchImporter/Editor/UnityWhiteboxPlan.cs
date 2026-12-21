using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.Serialization.Json;
using System.Xml;
using System.Xml.Linq;
using UnityEngine;

namespace LevelWorkbenchImporter
{
    internal sealed class PreviewPlan
    {
        internal string Title;
        internal readonly Dictionary<string, string> Floors = new Dictionary<string, string>(StringComparer.Ordinal);
        internal readonly List<PreviewPart> Parts = new List<PreviewPart>();
    }

    internal sealed class PreviewPart
    {
        internal string Floor;
        internal string Category;
        internal string Name;
        internal Vector3 Pivot;
        internal Color32 Color;
        internal PreviewGeometry Geometry;
    }

    internal static class UnityWhiteboxPlan
    {
        private const int MaxFileBytes = 32 * 1024 * 1024;
        private const string Expected = "Expected a Level Workbench Unity structure JSON (LevelWorkbench_Unity_v1, left-handed XYZ in meters). Select the Unity export, not the UE export or source map.";
        private static string Text(XElement item, string key) => item?.Element(key)?.Value;
        private static bool Type(XElement item, string kind) => item?.Attribute("type")?.Value == kind;
        private static string Label(XElement item) => Text(item, "name") ?? Text(item, "id") ?? "Unnamed";
        private static bool Visible(XElement item) => Text(item, "active") != "false" && Text(item, "present") != "false" && Text(item, "primitive") != "Empty";
        private static string FloorId(XElement item) => Text(item, "floorId");
        private static string PathFloor(XElement item)
        {
            var parts = Text(item, "hierarchyPath")?.Split('/');
            return parts != null && parts.Length >= 3 && parts[0] == "Map" ? parts[1] : null;
        }

        private static XElement[] Entries(XElement parent, string key, bool required = false)
        {
            var field = parent.Element(key);
            if (field == null && !required) return Array.Empty<XElement>();
            if (!Type(field, "array") || field.Elements().Any(element => !Type(element, "object"))) throw new FormatException("Invalid Unity structure collection: " + key);
            return field.Elements().ToArray();
        }

        private static double NumericValue(XElement element, string label)
        {
            if (!Type(element, "number") || !double.TryParse(element.Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var result)
                || double.IsInfinity(result) || double.IsNaN(result) || Math.Abs(result) > 1e7) throw new FormatException("Invalid numeric field: " + label);
            return result;
        }

        private static double NumericField(XElement parent, string key, double? fallback = null)
        {
            var field = parent.Element(key);
            return (field == null || Type(field, "null")) && fallback.HasValue ? fallback.Value : NumericValue(field, Label(parent) + "/" + key);
        }

        private static double[] Tuple(XElement element, int count, string label)
        {
            if (!Type(element, "array")) throw new FormatException("Invalid vector: " + label);
            var values = element.Elements().Select(point => NumericValue(point, label)).ToArray();
            if (values.Length != count) throw new FormatException("Invalid vector length: " + label);
            return values;
        }

        private static Vector3 Vector(XElement item, string key)
        {
            var values = Tuple(item.Element(key), 3, Label(item) + "/" + key);
            return new Vector3((float)values[0], (float)values[1], (float)values[2]);
        }

        private static PlanPoint[] Footprint(XElement item)
        {
            var polygon = item.Element("polygonXZ");
            if (!Type(polygon, "array")) throw new FormatException("Missing footprint: " + Label(item));
            var points = polygon.Elements().Select(point => Tuple(point, 2, Label(item))).Select(point => new PlanPoint(point[0], point[1])).ToArray();
            if (points.Length < 3 || points.Length > 1024) throw new FormatException("Invalid footprint length: " + Label(item));
            return points;
        }

        private static float Yaw(XElement item)
        {
            if (item.Element("rotationEuler") == null) return 0;
            var angles = Vector(item, "rotationEuler");
            if (angles.x % 360 != 0 || angles.z % 360 != 0) throw new FormatException("Unexpected non-yaw rotation: " + Label(item));
            return angles.y % 360;
        }

        private static Vector3 Size(XElement item, string field)
        {
            var size = Vector(item, field);
            if (size.x < 0 || size.y < 0 || size.z < 0) throw new FormatException("Negative geometry size: " + Label(item));
            return size;
        }

        private static Color32 ColorOf(XElement item, string field = "colorHex", string fallback = "#c8bda8", bool opaque = false)
        {
            if (!ColorUtility.TryParseHtmlString(Text(item, field) ?? fallback, out var color) && !ColorUtility.TryParseHtmlString(fallback, out color)) color = Color.white;
            color.a = opaque ? 1 : Mathf.Clamp01((float)NumericField(item, "alpha", 1));
            return color;
        }

        private static bool Axis(string actual, string expected) => actual == expected || (actual != null && actual.StartsWith(expected + " ", StringComparison.Ordinal));

        internal static PreviewPlan Read(string path)
        {
            if (!string.Equals(Path.GetExtension(path), ".json", StringComparison.OrdinalIgnoreCase)) throw new FormatException(Expected);
            byte[] bytes;
            using (var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (stream.Length == 0 || stream.Length > MaxFileBytes) throw new FormatException("Unity structure JSON must be between 1 byte and 32 MB.");
                using (var reader = new BinaryReader(stream)) bytes = reader.ReadBytes((int)stream.Length);
            }
            XElement root;
            try
            {
                var quotas = new XmlDictionaryReaderQuotas { MaxDepth = 64, MaxStringContentLength = MaxFileBytes, MaxArrayLength = MaxFileBytes, MaxBytesPerRead = 16384, MaxNameTableCharCount = 1048576 };
                using (var reader = JsonReaderWriterFactory.CreateJsonReader(bytes, quotas)) root = XElement.Load(reader);
            }
            catch (Exception error) when (error is XmlException || error is System.Runtime.Serialization.SerializationException)
            {
                throw new FormatException("The selected file is not valid JSON: " + error.Message, error);
            }
            var coordinates = root.Element("coordinateSystem");
            if (!Type(root, "object") || Text(root, "unitySpecVersion") != "LevelWorkbench_Unity_v1" || !Type(root.Element("schemaVersion"), "number") || Text(root, "schemaVersion") != "1"
                || Text(coordinates, "units") != "m" || Text(coordinates, "handedness") != "left" || !Axis(Text(coordinates, "rightAxis"), "+X") || !Axis(Text(coordinates, "upAxis"), "+Y") || !Axis(Text(coordinates, "forwardAxis"), "+Z")) throw new FormatException(Expected);
            var plan = new PreviewPlan { Title = Text(root, "title") ?? Path.GetFileNameWithoutExtension(path) };
            foreach (var floor in Entries(root, "floors", true))
            {
                var floorId = Text(floor, "id");
                if (string.IsNullOrEmpty(floorId) || plan.Floors.ContainsKey(floorId)) throw new FormatException("The Unity structure has a missing or duplicate floor ID.");
                plan.Floors.Add(floorId, Text(floor, "name") ?? floorId);
            }
            if (plan.Floors.Count == 0) throw new FormatException("The Unity structure has no floors.");

            void CheckFloor(string floorId, string label)
            {
                if (floorId == null || !plan.Floors.ContainsKey(floorId)) throw new FormatException("Unknown floor for " + label + ": " + floorId);
            }

            void Add(string floorId, string category, string label, Vector3 pivot, Color32 color, Action<PreviewGeometry> build)
            {
                CheckFloor(floorId, label);
                var geometry = new PreviewGeometry();
                build(geometry);
                if (geometry.TriangleCount > 0) plan.Parts.Add(new PreviewPart { Floor = floorId, Category = category, Name = label, Pivot = pivot, Color = color, Geometry = geometry });
            }

            void AddBox(XElement item, string category, string floorId = null, string position = "position", string size = "scale", string color = "colorHex", string name = null)
            {
                var pivot = Vector(item, position);
                var extent = Size(item, size);
                var yaw = Yaw(item);
                Add(floorId ?? FloorId(item), category, name ?? Label(item), pivot, ColorOf(item, color), geometry => geometry.Box(pivot, extent, yaw));
            }

            var rooms = Entries(root, "rooms", true);
            var openings = new Dictionary<(string, string), List<PlanPoint[]>>();
            foreach (var room in rooms)
            {
                var floor = FloorId(room); var id = Text(room, "id");
                CheckFloor(floor, Label(room));
                if (string.IsNullOrEmpty(id) || openings.ContainsKey((floor, id))) throw new FormatException("Missing or duplicate room ID in Unity structure.");
                openings.Add((floor, id), new List<PlanPoint[]>());
            }
            foreach (var opening in Entries(root, "stairHoles").Where(Visible))
            {
                var target = (FloorId(opening), Text(opening, "roomId"));
                if (!openings.TryGetValue(target, out var roomOpenings)) throw new FormatException("A stair opening targets an unknown floor/room: " + target);
                roomOpenings.Add(Footprint(opening));
            }
            foreach (var room in rooms.Where(Visible))
            {
                var floor = FloorId(room); var id = Text(room, "id");
                var footprint = Footprint(room);
                var top = NumericField(room, "topYM"); var thickness = NumericField(room, "thicknessM");
                if (thickness <= 0) throw new FormatException("Invalid floor slab thickness: " + id);
                var pivot = Vector(room, "position");
                Add(floor, "Rooms", Label(room), pivot, ColorOf(room), geometry => geometry.Footprint(footprint, top - thickness, thickness, openings[(floor, id)], id));
            }
            foreach (var wall in Entries(root, "walls").Where(Visible))
            {
                if (Text(wall, "wallType") != "railing") { AddBox(wall, "Walls"); continue; }
                var center = Vector(wall, "position"); var extent = Size(wall, "scale"); var yaw = Yaw(wall);
                Add(FloorId(wall), "Railings", Label(wall), center, ColorOf(wall), geometry => geometry.Rail(center, extent, yaw));
            }
            foreach (var lintel in Entries(root, "lintels").Where(Visible)) AddBox(lintel, "Lintels");
            foreach (var door in Entries(root, "doors").Where(Visible))
            {
                if (Text(door, "initial") == "closed") AddBox(door, "Doors", position: "leafPosition", size: "leafScale", color: "leafColorHex", name: Text(door, "closedLeafName") ?? Label(door) + "__ClosedLeaf");
            }
            foreach (var window in Entries(root, "windows").Where(Visible))
            {
                AddBox(window, "Windows");
                var center = Vector(window, "position"); var extent = Size(window, "scale"); var yaw = Yaw(window);
                var frame = Mathf.Min(.06f, extent.x / 3, extent.y / 3);
                if (frame <= 0) continue;
                var axis = Quaternion.Euler(0, yaw, 0) * Vector3.right;
                Add(FloorId(window), "WindowFrames", Label(window) + "__Frame", center, ColorOf(window, "frameColorHex", "#55636b", true), geometry =>
                {
                    for (var sign = -1; sign <= 1; sign += 2)
                    {
                        geometry.Box(center + axis * (sign * (extent.x - frame) / 2), new Vector3(frame, extent.y, .16f), yaw);
                        geometry.Box(center + Vector3.up * (sign * (extent.y - frame) / 2), new Vector3(extent.x - 2 * frame, frame, .16f), yaw);
                    }
                });
            }
            foreach (var stair in Entries(root, "stairs").Where(Visible))
            {
                foreach (var step in Entries(stair, "steps", true).Where(Visible)) AddBox(step, "Stairs", FloorId(step) ?? PathFloor(step) ?? PathFloor(stair) ?? Text(stair, "fromFloorId"));
            }
            void AddObject(XElement item, string category)
            {
                var primitive = Text(item, "primitive");
                if (primitive == "Cube") { AddBox(item, category); return; }
                if (primitive != "PolygonExtrude") throw new FormatException("Unsupported Unity structure primitive: " + Label(item));
                var pivot = Vector(item, "position"); var height = NumericField(item, "heightM", Size(item, "scale").y);
                if (height < 0) throw new FormatException("Invalid extrusion height: " + Label(item));
                if (height == 0) return;
                var bottom = NumericField(item, "bottomYM", pivot.y - height / 2);
                var footprint = Footprint(item);
                Add(FloorId(item), category, Label(item), pivot, ColorOf(item), geometry => geometry.Footprint(footprint, bottom, height, Array.Empty<PlanPoint[]>(), Label(item)));
            }
            foreach (var item in Entries(root, "objects").Where(Visible)) AddObject(item, Text(item, "kind") == "roof" ? "Roofs" : "Objects");
            foreach (var water in Entries(root, "water").Where(Visible)) AddObject(water, "Water");
            foreach (var enemy in Entries(root, "enemies").Where(Visible))
            {
                var bottom = Vector(enemy, "bottomPosition"); var pivot = Vector(enemy, "position");
                var radius = (float)NumericField(enemy, "capsuleRadiusM"); var height = (float)NumericField(enemy, "capsuleHeightM");
                if (radius <= 0 || height <= 0) throw new FormatException("Invalid enemy marker: " + Label(enemy));
                Add(FloorId(enemy), "Enemy Markers", Label(enemy), pivot, ColorOf(enemy, fallback: "#b7524b"), geometry => geometry.Marker(bottom, radius, height));
            }
            if (plan.Parts.Count == 0) throw new FormatException("The selected Unity structure has no visible model geometry.");
            return plan;
        }
    }
}
