import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSchoolService, prepareSchools } from '../server/school-service.ts';
const directory=process.argv[2];
if(!directory || !statSync(resolve(directory,'content.db')).isFile() ||
  JSON.parse(readFileSync(resolve(directory,'migration-complete.json'),'utf8')).provider!=='payload')
  throw Error('Expected a prepared Payload directory.');
prepareSchools(directory);
const schools=createSchoolService(directory);
try {
  const state=schools.adminState();
  console.log(JSON.stringify({schools:state.schools.length,publications:state.items.length,students:state.students.length}));
} finally {schools.close();}
