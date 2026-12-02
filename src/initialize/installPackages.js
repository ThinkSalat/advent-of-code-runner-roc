import { spawn } from 'node:child_process';
import { getConfigValue } from '../config.js';
import { logger } from '../logger.js';

/**
 * The command used to install the users packages.
 */
export const installCommand = 'pnpm install --prod';

/**
 * Install packages for the user with pnpm.
 */
export const installPackages = async () => {
  logger.debug('installing packages with pnpm');
  await new Promise((resolve, reject) => {
    // run through the shell so windows resolves pnpm.cmd / pnpm.exe
    // (node refuses to spawn .cmd files without a shell, CVE-2024-27980).
    const childProcess = spawn(installCommand, {
      cwd: getConfigValue('cwd'),
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: false,
      shell: true,
    });

    // we have to buffer the child process std err
    // and output it at the exit in order to get the log order correct
    // otherwise it comes out in a confusing order.
    let errBuffer = '';
    childProcess.stderr.on('data', (data) => {
      errBuffer += data;
    });

    // handle error related to spawning / communicating with the process
    childProcess.once('error', (error) => {
      reject(error);
    });

    // handle exit (success or failure of command)
    childProcess.once('exit', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `Failed to install packages with pnpm (is pnpm installed? https://pnpm.io/installation): ${errBuffer}`
          )
        );
      }
    });
  });
};
