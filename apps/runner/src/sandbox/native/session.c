// Starts a program in a session of its own. session <program> [arguments]
#include <stdio.h>

#include "session.h"

int main(int count, char **given) {
  if (count < 2) return 2;
  if (!own_session()) {
    fprintf(stderr, "The closed space got no session of its own. Nothing was started.\n");
    return 126;
  }
  execv(given[1], given + 1);
  perror("The closed space did not start");
  return 126;
}
