"""Build the public website in _site/ (for GitHub Pages): the 3D ride at the root, the flat map in map/.
Run from the project root, after build_page.py: python3 src/build_site.py"""
import pathlib, shutil

def swap(text, old, new):
    assert text.count(old) == 1, f'expected once: {old}'
    return text.replace(old, new)

out = pathlib.Path('_site'); (out/'map').mkdir(parents=True, exist_ok=True); (out/'.nojekyll').touch()
for f in ('city.js', 'ride.js', 'city.json', 'harbor.json'): shutil.copy(f'ride/{f}', out/f)
shutil.copy('assets/preview.jpg', out/'preview.jpg')  # the picture shown when a link is shared (og:image)
ride = pathlib.Path('ride/index.html').read_text()
(out/'index.html').write_text(ride)
flat = pathlib.Path('index.html').read_text()
(out/'map'/'index.html').write_text(flat)
print('Built', out)
