#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

function printUsage() {
  console.log('\x1b[35m=== WASABI App Scaffolder ===\x1b[0m');
  console.log('Usage:');
  console.log('  \x1b[32mnpx create-wasabi-app <project-directory>\x1b[0m');
  console.log();
}

function main() {
  const targetDirArg = process.argv[2];
  if (!targetDirArg || targetDirArg === '--help' || targetDirArg === '-h') {
    printUsage();
    process.exit(1);
  }

  const targetDir = path.resolve(process.cwd(), targetDirArg);
  const projectName = path.basename(targetDir);
  const projectNameUnderscores = projectName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();

  console.log(`Creating a new WASABI app in \x1b[36m${targetDir}\x1b[0m...`);

  // Ensure target directory exists and is empty
  if (fs.existsSync(targetDir)) {
    const files = fs.readdirSync(targetDir);
    if (files.length > 0) {
      console.error(`\x1b[31mError: Directory '${targetDir}' already exists and is not empty.\x1b[0m`);
      process.exit(1);
    }
  } else {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  // Locate template directory relative to this script
  const templateDir = path.join(__dirname, '..', 'template');
  if (!fs.existsSync(templateDir)) {
    console.error(`\x1b[31mError: Template directory not found at '${templateDir}'.\x1b[0m`);
    process.exit(1);
  }

  // Recursive copy helper
  function copyRecursiveSync(src, dest) {
    const stats = fs.statSync(src);
    if (stats.isDirectory()) {
      fs.mkdirSync(dest, { recursive: true });
      fs.readdirSync(src).forEach(childItemName => {
        copyRecursiveSync(
          path.join(src, childItemName),
          path.join(dest, childItemName)
        );
      });
    } else {
      fs.copyFileSync(src, dest);
    }
  }

  // Copy template files
  try {
    copyRecursiveSync(templateDir, targetDir);
    console.log('Project files copied successfully.');
  } catch (err) {
    console.error(`\x1b[31mError copying project files: ${err.message}\x1b[0m`);
    process.exit(1);
  }

  // Customize files to match the new project name
  const filesToCustomize = [
    {
      file: path.join(targetDir, 'guest', 'Cargo.toml'),
      replaces: [
        { from: 'name = "wasm-guest"', to: `name = "${projectName}-guest"` }
      ]
    },
    {
      file: path.join(targetDir, 'host', 'Cargo.toml'),
      replaces: [
        { from: 'name = "wasabi-host"', to: `name = "${projectName}-host"` }
      ]
    },
    {
      file: path.join(targetDir, 'build.sh'),
      replaces: [
        { from: '-p wasm-guest', to: `-p ${projectName}-guest` },
        { from: '-p wasabi-host', to: `-p ${projectName}-host` },
        { from: 'wasm_guest.wasm', to: `${projectNameUnderscores}_guest.wasm` },
        { from: 'WASABI Build Orchestrator', to: `${projectName.toUpperCase()} Build Orchestrator` },
        { from: 'WASABI Framework', to: `${projectName.toUpperCase()} App` }
      ]
    },
    {
      file: path.join(targetDir, 'host', 'src', 'main.rs'),
      replaces: [
        { from: 'wasm_guest.wasm', to: `${projectNameUnderscores}_guest.wasm` },
        { from: 'WASABI - High-Speed Binary IPC Runtime', to: `${projectName.toUpperCase()} - Desktop Runtime` },
        { from: 'wasabi-host', to: `${projectName}-host` }
      ]
    },
    {
      file: path.join(targetDir, 'host', 'src', 'frontend', 'index.html'),
      replaces: [
        { from: 'WASABI <span class="badge">v0.1.0</span>', to: `${projectName.toUpperCase()} <span class="badge">v0.1.0</span>` },
        { from: 'WASABI - High-Performance Binary IPC', to: `${projectName.toUpperCase()}` }
      ]
    }
  ];

  for (const item of filesToCustomize) {
    if (fs.existsSync(item.file)) {
      try {
        let content = fs.readFileSync(item.file, 'utf8');
        for (const replacement of item.replaces) {
          content = content.split(replacement.from).join(replacement.to);
        }
        fs.writeFileSync(item.file, content, 'utf8');
      } catch (err) {
        console.warn(`\x1b[33mWarning: Failed to customize ${item.file}: ${err.message}\x1b[0m`);
      }
    }
  }

  // Ensure build.sh in the target directory is executable
  const targetBuildScript = path.join(targetDir, 'build.sh');
  if (fs.existsSync(targetBuildScript)) {
    try {
      fs.chmodSync(targetBuildScript, 0o755);
    } catch (err) {
      console.warn(`\x1b[33mWarning: Failed to set executable permission on build.sh: ${err.message}\x1b[0m`);
    }
  }

  console.log();
  console.log(`\x1b[32mSuccess! Created ${projectName} in ${targetDir}\x1b[0m`);
  console.log('Inside that directory, you can run:');
  console.log();
  console.log('  \x1b[36m./build.sh\x1b[0m');
  console.log('    Builds the WASI guest module, compiles the native Host desktop shell,');
  console.log('    and launches the application in your GUI environment.');
  console.log();
  console.log('Happy hacking!');
}

main();
