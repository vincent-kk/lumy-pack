import { execa } from 'execa';

/** Grace period before execa escalates an aborted tool from SIGTERM to SIGKILL. */
const MEDIA_TOOL_FORCE_KILL_DELAY_MS = 2000;

/**
 * Run a bundled media tool (ffmpeg or ffprobe) without a shell and resolve its standard output.
 * @param file - Absolute path of the tool binary.
 * @param args - Command-line arguments, passed verbatim.
 * @param signal - Optional abort signal. Aborting sends SIGTERM, then SIGKILL after 2000 ms;
 *   without a signal the tool runs exactly as a plain `execa(file, args)` call.
 * @returns The standard output after the tool exits successfully.
 * @throws `signal.reason` when the signal is aborted before or during the run; an already
 *   aborted signal never spawns the tool. Any other tool failure propagates unchanged.
 */
export async function runMediaTool(
  file: string,
  args: string[],
  signal?: AbortSignal,
): Promise<string> {
  if (!signal) return (await execa(file, args)).stdout;
  signal.throwIfAborted();
  try {
    const { stdout } = await execa(file, args, {
      cancelSignal: signal,
      forceKillAfterDelay: MEDIA_TOOL_FORCE_KILL_DELAY_MS,
    });
    return stdout;
  } catch (error) {
    // execa settles after the tool exits, with an ExecaError whose cause is the reason.
    signal.throwIfAborted();
    throw error;
  }
}
