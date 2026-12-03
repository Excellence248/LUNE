// Lets the tests import the server's TypeScript files, which import each other without ".ts" at the end.
import { register } from 'node:module';
register('./ts-resolve.mjs', import.meta.url);
