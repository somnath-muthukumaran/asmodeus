// Takes the place of the shell of a coding tool on a Mac. It leaves the space of
// the tool and starts the real shell in the closer space for commands. Where that
// is comes from the place of this program, which nobody inside can change, and
// never from its arguments or its environment.
#include <libgen.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "session.h"

#define NAMES 64

int main(int count, char **given) {
  char found[PATH_MAX], self[PATH_MAX], run[PATH_MAX];
  uint32_t size = sizeof found;
  if (_NSGetExecutablePath(found, &size) != 0 || !realpath(found, self)) return 126;
  char *name = strrchr(self, '/') + 1;
  char *shell = strcmp(name, "zsh") == 0 ? "/bin/zsh" : strcmp(name, "sh") == 0 ? "/bin/sh" : "/bin/bash";
  char copy[PATH_MAX];
  strlcpy(copy, self, sizeof copy);
  strlcpy(run, dirname(copy), sizeof run);
  strlcpy(copy, run, sizeof copy);
  strlcpy(run, dirname(copy), sizeof run);

  char profile[PATH_MAX + 16], names[PATH_MAX + 16];
  snprintf(profile, sizeof profile, "%s/inner.sb", run);
  snprintf(names, sizeof names, "%s/inner.env", run);
  if (access(profile, R_OK) != 0) {
    fprintf(stderr, "The closed space is missing. Nothing was started.\n");
    return 126;
  }
  if (!own_session()) {
    fprintf(stderr, "The closed space got no session of its own. Nothing was started.\n");
    return 126;
  }
  char *env[NAMES + 1] = {0};
  FILE *file = fopen(names, "r");
  if (!file) return 126;
  char *line = NULL;
  size_t room = 0;
  ssize_t length;
  for (int i = 0; i < NAMES && (length = getline(&line, &room, file)) > 0; i++) {
    if (line[length - 1] == '\n') line[length - 1] = 0;
    env[i] = strdup(line);
  }
  fclose(file);

  char **start = calloc((size_t)count + 8, sizeof *start);
  if (!start) return 126;
  int n = 0;
  start[n++] = "sandbox-exec";
  start[n++] = "-f";
  start[n++] = profile;
  // With a guard the line is looked at first, inside the space, and then the
  // same shell is started.
  char guard[PATH_MAX + 16];
  snprintf(guard, sizeof guard, "%s/guard/line", run);
  if (access(guard, F_OK) == 0) {
    start[n++] = "/bin/bash";
    start[n++] = "-p";
    start[n++] = guard;
  }
  start[n++] = shell;
  for (int i = 1; i < count; i++) start[n++] = given[i];
  execve("/usr/bin/sandbox-exec", start, env);
  perror("The closed space did not start");
  return 126;
}
