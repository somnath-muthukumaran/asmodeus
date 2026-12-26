// What a space may not read of other programs holds only for those in another
// process group, and a group can be joined from inside the same session. So every
// space gets a session of its own. A program that leads a group has to leave it
// first. The number of its group stays the same.
#include <unistd.h>

static int own_session(void) {
  if (getsid(0) == getpid() || setsid() > 0) return 1;
  return setpgid(0, getpgid(getppid())) == 0 && setsid() > 0;
}
