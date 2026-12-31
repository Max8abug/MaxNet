/* A way to the MaxNet site for a Mac whose own secure connections are too old.
   WebKit talks to this app on 127.0.0.1, and this app talks to the site. */
#ifndef MAXNET_BRIDGE_H
#define MAXNET_BRIDGE_H

/* roots: a PEM file with the certificate authorities to trust. Returns the port, or 0. */
int bridge_start(const char *host, const char *port, const char *roots, char *problem, unsigned long size);

#endif
