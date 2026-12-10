#!/usr/bin/env node
import { mainAsync } from '../src/cli.js';

process.exitCode = await mainAsync(process.argv.slice(2));
