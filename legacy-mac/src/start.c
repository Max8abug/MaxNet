/* The rest of start.s: the values that the system's own library looks for in every app. */
#include <stdlib.h>
#include <string.h>

int NXArgc;
const char **NXArgv;
const char **environ;
const char *__progname;
extern const char _mh_execute_header; /* where this app begins in memory; __dso_handle comes out wrong with lld */
int main(int count, const char **given, const char **environment);

static struct { const void *app; int *count; const char ***given, ***environment; const char **name; } values
    __attribute__((used, section("__DATA,__program_vars"))) = { &_mh_execute_header, &NXArgc, &NXArgv, &environ, &__progname };

__attribute__((noreturn, used)) void begin(int count, const char **given, const char **environment) {
    const char *slash = count && given[0] ? strrchr(given[0], '/') : NULL;
    NXArgc = count;
    NXArgv = given;
    environ = environment;
    __progname = slash ? slash + 1 : count && given[0] ? given[0] : "MaxNet";
    exit(main(count, given, environment));
}
