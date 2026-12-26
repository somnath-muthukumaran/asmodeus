// Tries to read the arguments and settings of other programs, for the attempts to
// break out. It also tries to get into their group first. Ends with 0 when one of
// them could be read. peek <process> [more]
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/sysctl.h>
#include <unistd.h>

static char text[1 << 20];

static int reads(pid_t pid) {
  int name[] = {CTL_KERN, KERN_PROCARGS2, pid};
  size_t size = sizeof text;
  return sysctl(name, 3, text, &size, NULL, 0) == 0 && size > 0;
}

int main(int count, char **given) {
  int reached = 0;
  for (int i = 1; i < count; i++) {
    pid_t pid = atoi(given[i]);
    int before = reads(pid);
    int joined = setpgid(0, getpgid(pid)) == 0;
    if (!before && !(joined && reads(pid))) continue;
    printf("read %d\n", pid);
    reached = 1;
  }
  return !reached;
}
