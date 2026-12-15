// Entry for `node --test test/`: newer Node resolves the directory to this file, older Node scans it.
// Either way the tests in hidelists.test.mjs run.
import("./hidelists.test.mjs");
