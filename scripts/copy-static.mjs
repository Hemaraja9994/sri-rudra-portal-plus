// Copies the theme files (static/__srr) next to the built dashboards: dist/__srr,
// and the PDF library used by the Excel / PDF report buttons: dist/__srr/vendor (served from the
// portal itself, so nothing is loaded from other sites).
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
cpSync('static/__srr', 'dist/__srr', { recursive: true });
mkdirSync('dist/__srr/vendor', { recursive: true });
cpSync('node_modules/jspdf/dist/jspdf.umd.min.js', 'dist/__srr/vendor/jspdf.umd.min.js');
cpSync('node_modules/jspdf-autotable/dist/jspdf.plugin.autotable.min.js', 'dist/__srr/vendor/jspdf.plugin.autotable.min.js');
cpSync('node_modules/jspdf/LICENSE', 'dist/__srr/vendor/jspdf-LICENSE.txt');
cpSync('node_modules/jspdf-autotable/LICENSE.txt', 'dist/__srr/vendor/jspdf-autotable-LICENSE.txt');
console.log('copied static/__srr -> dist/__srr (+ vendor PDF library)');
