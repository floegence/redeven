// Darwin's getattrlist(2) guarantees identical data for the same object and
// nonzero write generation. This is a witness for a previous SHA-256 scan,
// never a substitute for computing the initial digest. Unsupported volumes,
// raced entries and missing attributes disable the shortcut for this tree.
#include <CommonCrypto/CommonDigest.h>
#include <fcntl.h>
#include <limits.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/attr.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <sys/vnode.h>
#include <unistd.h>

// Darwin packs attribute records on 4-byte boundaries in attribute-bit order.
#pragma pack(push, 4)
struct entry {
    uint32_t length;
    attribute_set_t returned;
    attrreference_t name;
    fsobj_type_t type;
    struct timespec change;
    uint32_t mode;
    uint32_t generation;
    uint64_t id;
    off_t size;
};
#pragma pack(pop)

static struct attrlist attrs = {
    .bitmapcount = ATTR_BIT_MAP_COUNT,
    .commonattr = ATTR_CMN_RETURNED_ATTRS | ATTR_CMN_NAME | ATTR_CMN_OBJTYPE |
        ATTR_CMN_CHGTIME | ATTR_CMN_ACCESSMASK | ATTR_CMN_GEN_COUNT | ATTR_CMN_FILEID,
    .fileattr = ATTR_FILE_DATALENGTH,
};

static CC_SHA256_CTX digest;
static dev_t device;
static char boundary[PATH_MAX];
#define ADD(field) CC_SHA256_Update(&digest, &(field), sizeof(field))
#define REQUIRE(condition) do { if (!(condition)) exit(1); } while (0)

static void visit(int fd, uint64_t expected) {
    struct stat before, after;
    REQUIRE(fd >= 0 && fstat(fd, &before) == 0 && before.st_dev == device && before.st_ino == expected);
    ADD(before.st_ino);
    ADD(before.st_mode);
    const size_t capacity = 64 * 1024;
    char *buf = malloc(capacity);
    REQUIRE(buf);
    for (;;) {
        int count = getattrlistbulk(fd, &attrs, buf, capacity, FSOPT_ATTR_CMN_EXTENDED | FSOPT_PACK_INVAL_ATTRS);
        REQUIRE(count >= 0);
        if (!count) break;
        size_t offset = 0;
        for (int i = 0; i < count; ++i) {
            REQUIRE(capacity - offset >= offsetof(struct entry, size));
            const struct entry *e = (const void *)(buf + offset);
            REQUIRE(e->length >= offsetof(struct entry, size) && e->length <= capacity - offset &&
                    e->returned.commonattr == attrs.commonattr);
            offset += e->length;
            const size_t start = offsetof(struct entry, name) + e->name.attr_dataoffset;
            REQUIRE(start >= offsetof(struct entry, size) && start < e->length && e->name.attr_length > 1 && e->name.attr_length <= e->length - start);
            const char *name = (const char *)e + start;
            REQUIRE(strnlen(name, e->name.attr_length) + 1 == e->name.attr_length && !strchr(name, '/'));
            if (e->type == VDIR && (!strcmp(name, ".cache") || !strcmp(name, ".vite") || !strcmp(name, ".vite-temp"))) continue;
            ADD(e->type);
            CC_SHA256_Update(&digest, name, e->name.attr_length);
            ADD(e->id);
            ADD(e->mode);
            if (e->type == VDIR) {
                visit(openat(fd, name, O_RDONLY | O_NOFOLLOW | O_DIRECTORY), e->id);
            } else if (e->type == VLNK) {
                // Links can point through ignored directories. Recheck containment
                // even if the link text itself didn't change.
                char dir[PATH_MAX], file[PATH_MAX], target[PATH_MAX];
                REQUIRE(fcntl(fd, F_GETPATH, dir) == 0);
                int n = snprintf(file, sizeof file, "%s/%s", dir, name);
                REQUIRE(n > 0 && n < (int)sizeof file && realpath(file, target));
                size_t len = strlen(boundary);
                REQUIRE(!strncmp(target, boundary, len) && target[len] == '/');
                char relative[PATH_MAX];
                strcpy(relative, target + len + 1);
                char *part, *rest = relative;
                while ((part = strsep(&rest, "/"))) {
                    REQUIRE(strcmp(part, ".cache") && strcmp(part, ".vite") && strcmp(part, ".vite-temp"));
                }
                ssize_t size = readlinkat(fd, name, target, sizeof target);
                REQUIRE(size > 0 && size < (ssize_t)sizeof target);
                ADD(size);
                CC_SHA256_Update(&digest, target, (CC_LONG)size);
            } else {
                REQUIRE(e->type == VREG && start >= sizeof(*e) && e->returned.fileattr == attrs.fileattr && e->generation != 0);
                ADD(e->generation);
                ADD(e->size);
                ADD(e->change.tv_sec);
                ADD(e->change.tv_nsec);
            }
        }
    }
    free(buf);
    REQUIRE(fstat(fd, &after) == 0 && before.st_ctimespec.tv_sec == after.st_ctimespec.tv_sec &&
            before.st_ctimespec.tv_nsec == after.st_ctimespec.tv_nsec && close(fd) == 0);
    const uint32_t end = 0;
    ADD(end);
}

int main(int argc, char **argv) {
    REQUIRE(argc == 2);
    int fd = open(argv[1], O_RDONLY | O_NOFOLLOW | O_DIRECTORY);
    struct statfs fs;
    struct stat root;
    REQUIRE(fd >= 0 && fstatfs(fd, &fs) == 0 && !strcmp(fs.f_fstypename, "apfs") &&
            fstat(fd, &root) == 0 && fcntl(fd, F_GETPATH, boundary) == 0);
    device = root.st_dev;
    CC_SHA256_Init(&digest);
    ADD(fs.f_fsid);
    visit(fd, root.st_ino);
    unsigned char bytes[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256_Final(bytes, &digest);
    for (size_t i = 0; i < sizeof bytes; ++i) printf("%02x", bytes[i]);
    return 0;
}
