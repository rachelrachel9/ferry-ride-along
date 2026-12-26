"""Puts data.json into template.html and writes ../index.html. Usage: build_page.py path/to/data.json"""
import json,sys,pathlib
h=pathlib.Path(__file__).parent
def page(template,data):
  # stop names come from outside, so < is escaped to keep them from closing the script tag
  return template.replace('/*DATA*/',json.dumps(data,separators=(',',':')).replace('<','\\u003c'))
if __name__=='__main__':
  (h.parent/'index.html').write_text(page((h/'template.html').read_text(),json.load(open(sys.argv[1]))))
