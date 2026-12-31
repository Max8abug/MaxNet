# Where the app begins on Mac OS X 10.6. Newer systems start apps another way, so newer tools
# no longer come with this (Apple's version is crt1.10.6.o, from its open source Csu).
    .text
    .globl start
    .align 4
start:
    pushq $0
    movq  %rsp, %rbp
    andq  $-16, %rsp
    movl  8(%rbp), %edi          # how many arguments
    leaq  16(%rbp), %rsi         # the arguments
    leal  1(%rdi), %edx
    leaq  (%rsi,%rdx,8), %rdx    # the environment
    callq _begin
    hlt
