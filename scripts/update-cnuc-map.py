"""Build the CNUC display layer from a ZIP containing the exported KML."""

import argparse
import gzip
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile


NS = {'k': 'http://www.opengis.net/kml/2.2'}
DISPLAY_TOLERANCE = 0.0007  # degrees, for display only
FIELDS = (
    'uc_id', 'cd_cnuc', 'nome_uc', 'grupo', 'categoria', 'esfera', 'uf',
    'municipio', 'ha_total', 'cria_ato', 'quali_pol', 'situacao',
)
OUTPUT = Path(__file__).resolve().parents[1] / 'public/analise-territorial/reservas-brasil.geojson.gzip'


def simplify(points):
    """Keep endpoints and any vertices outside the line tolerance."""
    keep = {0, len(points) - 1}
    segments = [(0, len(points) - 1)]
    while segments:
        start, end = segments.pop()
        x, y = points[start]
        dx, dy = points[end][0] - x, points[end][1] - y
        length_squared = dx * dx + dy * dy
        farthest, distance_squared = start, DISPLAY_TOLERANCE ** 2
        for index in range(start + 1, end):
            px, py = points[index][0] - x, points[index][1] - y
            fraction = min(1, max(0, (px * dx + py * dy) / length_squared)) if length_squared else 0
            error = (px - fraction * dx) ** 2 + (py - fraction * dy) ** 2
            if error > distance_squared:
                farthest, distance_squared = index, error
        if farthest != start:
            keep.add(farthest)
            segments.extend(((start, farthest), (farthest, end)))
    return [points[index] for index in sorted(keep)]


def read_ring(text):
    points = [tuple(round(float(value), 6) for value in coordinate.split(',')[:2])
              for coordinate in text.split()]
    if len(set(points)) < 3:
        return None
    if points[0] != points[-1]:
        points.append(points[0])
    reduced = simplify(points)
    return reduced if len(set(reduced)) >= 3 else points


def read_features(archive_path):
    with ZipFile(archive_path) as archive:
        members = [name for name in archive.namelist() if name.lower().endswith('.kml')]
        if len(members) != 1:
            raise ValueError('Expected a ZIP containing one CNUC KML export')
        with archive.open(members[0]) as kml:
            for _, element in ET.iterparse(kml, events=('end',)):
                if element.tag != f'{{{NS["k"]}}}Placemark':
                    continue
                properties = {item.attrib['name']: item.text for item in element.findall('.//k:SimpleData', NS)
                              if item.attrib.get('name') in FIELDS and item.text}
                polygons = []
                for polygon in element.findall('.//k:Polygon', NS):
                    outer = read_ring(polygon.findtext('k:outerBoundaryIs/k:LinearRing/k:coordinates', '', NS))
                    if not outer:
                        continue
                    holes = [read_ring(node.text or '') for node in polygon.findall(
                        'k:innerBoundaryIs/k:LinearRing/k:coordinates', NS)]
                    polygons.append([outer, *(hole for hole in holes if hole)])
                if polygons:
                    yield {
                        'type': 'Feature', 'properties': properties,
                        'geometry': {'type': 'MultiPolygon', 'coordinates': polygons},
                    }
                element.clear()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    args = parser.parse_args()
    features = list(read_features(args.archive))
    if not features:
        raise ValueError('No CNUC polygons found')
    data = json.dumps({'type': 'FeatureCollection', 'features': features}, ensure_ascii=False, separators=(',', ':'))
    OUTPUT.write_bytes(gzip.compress(data.encode('utf-8'), compresslevel=6, mtime=0))
    print(f'{len(features)} CNUC features, {OUTPUT.stat().st_size:,} bytes')


if __name__ == '__main__':
    main()
