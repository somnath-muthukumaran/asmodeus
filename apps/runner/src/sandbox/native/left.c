// Lists the programs that are still in the space of one run on a Mac: those that
// are in a space and may write its folder, but not one that no space may write.
// Both have to exist. left <folder of the run> <other folder>
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

// Not documented by Apple. It answers 0 for allowed and 1 for not allowed.
int sandbox_check(pid_t, const char *, int, ...);
enum { FILTER_PATH = 1 };

int main(int count, char **given) {
  if (count != 3) return 2;
  int bytes = proc_listpids(PROC_UID_ONLY, getuid(), NULL, 0);
  if (bytes <= 0) return 1;
  bytes += 256 * (int)sizeof(pid_t);
  pid_t *all = malloc((size_t)bytes);
  if (!all) return 1;
  int n = proc_listpids(PROC_UID_ONLY, getuid(), all, bytes) / (int)sizeof *all;
  for (int i = 0; i < n; i++) {
    if (all[i] <= 1 || all[i] == getpid()) continue;
    if (sandbox_check(all[i], NULL, 0) != 1) continue;
    if (sandbox_check(all[i], "file-write-data", FILTER_PATH, given[1]) != 0) continue;
    if (sandbox_check(all[i], "file-write-data", FILTER_PATH, given[2]) == 0) continue;
    printf("%d\n", all[i]);
  }
  return 0;
}
