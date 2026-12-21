using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.Rendering;

namespace LevelWorkbenchImporter
{
    internal readonly struct PlanPoint
    {
        internal readonly double X;
        internal readonly double Z;

        internal PlanPoint(double x, double z) { X = x; Z = z; }
        public static PlanPoint operator +(PlanPoint first, PlanPoint second) => new PlanPoint(first.X + second.X, first.Z + second.Z);
        public static PlanPoint operator -(PlanPoint first, PlanPoint second) => new PlanPoint(first.X - second.X, first.Z - second.Z);
        public static PlanPoint operator *(PlanPoint point, double scale) => new PlanPoint(point.X * scale, point.Z * scale);
        internal double Dot(PlanPoint other) => X * other.X + Z * other.Z;
        internal double Cross(PlanPoint other) => X * other.Z - Z * other.X;
        internal double Length => Math.Sqrt(Dot(this));
        internal Vector3 At(double elevation) => new Vector3((float)X, (float)elevation, (float)Z);
    }

    internal sealed class PreviewGeometry
    {
        private const double Epsilon = 1e-7;
        private readonly List<Vector3> vertices = new List<Vector3>();
        private readonly List<Vector3> normals = new List<Vector3>();
        internal int TriangleCount => vertices.Count / 3;

        internal Mesh ToMesh(string name, Vector3 pivot)
        {
            var mesh = new Mesh { name = name, indexFormat = vertices.Count > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
            mesh.SetVertices(vertices.Select(vertex => vertex - pivot).ToList());
            mesh.SetNormals(normals);
            mesh.SetTriangles(Enumerable.Range(0, vertices.Count).ToArray(), 0);
            return mesh;
        }

        private void Triangle(Vector3 first, Vector3 second, Vector3 third, Vector3 outward)
        {
            var direction = Vector3.Cross(second - first, third - first);
            if (direction.sqrMagnitude < 1e-16f) return;
            if (Vector3.Dot(direction, outward) < 0) { var swap = second; second = third; third = swap; direction = -direction; }
            direction /= direction.magnitude;
            vertices.Add(first); vertices.Add(second); vertices.Add(third);
            normals.Add(direction); normals.Add(direction); normals.Add(direction);
        }

        private void Quad(Vector3 first, Vector3 second, Vector3 third, Vector3 fourth, Vector3 normal)
        {
            Triangle(first, second, third, normal);
            Triangle(first, third, fourth, normal);
        }

        internal void Box(Vector3 center, Vector3 size, float yaw)
        {
            if (size.x <= 0 || size.y <= 0 || size.z <= 0) return;
            var half = size * .5f;
            var rotation = Quaternion.Euler(0, yaw, 0);
            Vector3 At(float x, float y, float z) => center + rotation * new Vector3(x * half.x, y * half.y, z * half.z);
            var leftNearBottom = At(-1, -1, -1); var rightNearBottom = At(1, -1, -1);
            var leftFarBottom = At(-1, -1, 1); var rightFarBottom = At(1, -1, 1);
            var leftNearTop = At(-1, 1, -1); var rightNearTop = At(1, 1, -1);
            var leftFarTop = At(-1, 1, 1); var rightFarTop = At(1, 1, 1);
            Quad(leftNearBottom, rightNearBottom, rightNearTop, leftNearTop, rotation * Vector3.back);
            Quad(leftFarBottom, rightFarBottom, rightFarTop, leftFarTop, rotation * Vector3.forward);
            Quad(leftNearBottom, leftFarBottom, leftFarTop, leftNearTop, rotation * Vector3.left);
            Quad(rightNearBottom, rightFarBottom, rightFarTop, rightNearTop, rotation * Vector3.right);
            Quad(leftNearTop, rightNearTop, rightFarTop, leftFarTop, Vector3.up);
            Quad(leftNearBottom, rightNearBottom, rightFarBottom, leftFarBottom, Vector3.down);
        }

        internal void Rail(Vector3 center, Vector3 size, float yaw)
        {
            if (size.x <= 0 || size.y <= 0) return;
            var forward = Quaternion.Euler(0, yaw, 0) * Vector3.right;
            var count = Math.Min(4096, Math.Max(2, (int)Math.Ceiling(size.x / 1.2f) + 1));
            for (var post = 0; post < count; post++) Box(center + forward * (size.x * (post / (float)(count - 1) - .5f)), new Vector3(.06f, size.y, .06f), yaw);
            var top = Mathf.Min(.06f, size.y);
            Box(center + Vector3.up * ((size.y - top) / 2), new Vector3(size.x, top, .07f), yaw);
            Box(center, new Vector3(size.x, Mathf.Min(.04f, size.y), .04f), yaw);
        }

        internal void Marker(Vector3 bottom, float radius, float height)
        {
            const int count = 12;
            var top = bottom + Vector3.up * height;
            for (var side = 0; side < count; side++)
            {
                var start = side * 2 * Mathf.PI / count;
                var end = (side + 1) * 2 * Mathf.PI / count;
                var first = new Vector3(Mathf.Cos(start), 0, Mathf.Sin(start));
                var second = new Vector3(Mathf.Cos(end), 0, Mathf.Sin(end));
                Quad(bottom + first * radius, bottom + second * radius, top + second * radius, top + first * radius, first + second);
                Triangle(bottom, bottom + first * radius, bottom + second * radius, Vector3.down);
                Triangle(top, top + first * radius, top + second * radius, Vector3.up);
            }
        }

        private sealed class Edge
        {
            internal PlanPoint Start;
            internal PlanPoint Delta;
            internal double EndX => Start.X + Delta.X;
            internal PlanPoint At(double fraction) => Start + Delta * fraction;
            internal double DepthAt(double x) => Start.Z + Delta.Z * (x - Start.X) / Delta.X;
        }

        private static bool Contains(PlanPoint probe, IReadOnlyList<PlanPoint> ring)
        {
            var inside = false;
            for (var index = 0; index < ring.Count; index++)
            {
                var start = ring[index]; var end = ring[(index + 1) % ring.Count];
                if ((start.Z > probe.Z) != (end.Z > probe.Z) && probe.X < (end.X - start.X) * (probe.Z - start.Z) / (end.Z - start.Z) + start.X) inside = !inside;
            }
            return inside;
        }

        internal void Footprint(IReadOnlyList<PlanPoint> ring, double bottom, double height, IReadOnlyList<PlanPoint[]> holes, string label)
        {
            if (height <= 0) return;
            if (ring.Count < 3) throw new FormatException("Invalid footprint: " + label);
            var top = bottom + height;
            bool Filled(PlanPoint point) => Contains(point, ring) && !holes.Any(hole => Contains(point, hole));
            var edges = new List<Edge>();
            var breaks = new SortedSet<double>();
            foreach (var outline in new[] { ring }.Concat(holes))
            {
                for (var index = 0; index < outline.Count; index++)
                {
                    var start = outline[index]; var delta = outline[(index + 1) % outline.Count] - start;
                    if (delta.Length <= Epsilon) continue;
                    breaks.Add(start.X);
                    edges.Add(new Edge { Start = start, Delta = delta });
                }
            }
            var sides = new HashSet<(long, long, long, long)>();
            foreach (var edge in edges)
            {
                var factors = new SortedSet<double> { 0, 1 };
                var delta = edge.Delta; var length = delta.Length;
                void Add(double fraction) { if (fraction > Epsilon && fraction < 1 - Epsilon) factors.Add(fraction); }
                foreach (var other in edges)
                {
                    var offset = other.Start - edge.Start;
                    var cross = delta.Cross(other.Delta);
                    if (Math.Abs(cross) > Epsilon)
                    {
                        var onOther = offset.Cross(delta) / cross;
                        if (onOther >= -Epsilon && onOther <= 1 + Epsilon) Add(offset.Cross(other.Delta) / cross);
                    }
                    else if (Math.Abs(delta.Cross(offset)) <= length * Epsilon)
                    {
                        var squared = delta.Dot(delta);
                        Add(offset.Dot(delta) / squared);
                        Add((offset + other.Delta).Dot(delta) / squared);
                    }
                }
                var previous = 0d;
                foreach (var factor in factors)
                {
                    breaks.Add(edge.At(factor).X);
                    var span = (factor - previous) * length;
                    if (span <= Epsilon) { previous = factor; continue; }
                    var middle = edge.At((previous + factor) / 2);
                    var probe = Math.Min(1e-5, span / 100) / length;
                    var normal = new PlanPoint(-delta.Z, delta.X) * probe;
                    var left = Filled(middle + normal); var right = Filled(middle - normal);
                    if (left != right)
                    {
                        var first = edge.At(left ? previous : factor); var second = edge.At(left ? factor : previous);
                        long Key(double value) => (long)Math.Round(value * 1e7);
                        if (sides.Add((Key(first.X), Key(first.Z), Key(second.X), Key(second.Z))))
                        {
                            var side = second - first;
                            Quad(first.At(bottom), second.At(bottom), second.At(top), first.At(top), new Vector3((float)side.Z, 0, (float)-side.X));
                        }
                    }
                    previous = factor;
                }
            }
            var columns = breaks.ToArray();
            var filledArea = false;
            for (var index = 1; index < columns.Length; index++)
            {
                var left = columns[index - 1]; var right = columns[index];
                if (right - left <= Epsilon) continue;
                var middle = (left + right) / 2;
                var spans = edges.Where(edge => Math.Min(edge.Start.X, edge.EndX) < middle && Math.Max(edge.Start.X, edge.EndX) > middle).OrderBy(edge => edge.DepthAt(middle)).ToArray();
                for (var span = 1; span < spans.Length; span++)
                {
                    var lower = spans[span - 1]; var upper = spans[span];
                    var low = lower.DepthAt(middle); var high = upper.DepthAt(middle);
                    if (high - low <= Epsilon || !Filled(new PlanPoint(middle, (low + high) / 2))) continue;
                    filledArea = true;
                    var first = new PlanPoint(left, lower.DepthAt(left)); var second = new PlanPoint(right, lower.DepthAt(right));
                    var third = new PlanPoint(right, upper.DepthAt(right)); var fourth = new PlanPoint(left, upper.DepthAt(left));
                    Quad(first.At(top), second.At(top), third.At(top), fourth.At(top), Vector3.up);
                    Quad(first.At(bottom), second.At(bottom), third.At(bottom), fourth.At(bottom), Vector3.down);
                }
            }
            if (!filledArea && holes.Count == 0) throw new FormatException("Footprint has no filled area: " + label);
        }
    }
}
