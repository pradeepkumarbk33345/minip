import fs from 'fs';
import path from 'path';

let content = '';

try {
  const p = path.resolve(process.cwd(), 'src/data/bengaluru_waterlogging_road_matched.csv');
  if (fs.existsSync(p)) {
    content = fs.readFileSync(p, 'utf-8');
  }
} catch {
  // Safe fallback if fs is unavailable
}

export default content;
