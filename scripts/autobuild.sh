#!/usr/bin/env bash
set -e

# Packaging must not depend on NODE_ENV/BABEL_ENV from the caller's shell.
unset NODE_ENV BABEL_ENV

script_dir="$( cd "$( dirname "$0"  )" && pwd  )"
project_dir=$(dirname "$script_dir")
systype=$(uname -s)

. $script_dir/fns.sh --source-only

node "$project_dir/build/reproducibility.js"

# debug, pro
if [ -z $build_type ]; then
  build_type="debug"
fi

VERSION=$(node --eval="process.stdout.write(require('./package.json').version)");
RABBY_GIT_HASH=$(git rev-parse --short HEAD);

TARGET_FILE=$project_dir/tmp/RabbyDebug-v${VERSION}-${RABBY_GIT_HASH}.zip;

echo "[pack] VERSION is $VERSION";

# for mingw, download zip.exe from http://stahlworks.com/dev/index.php?tool=zipunzip and add to your path
if [ -z $NO_BUILD ]; then
    yarn;
    yarn build:${build_type};
fi
echo "[pack] built mv3 finished";

cd $project_dir;
rm -rf $project_dir/tmp/*.zip && mkdir -p $project_dir/tmp/;
git_utc0_time_linux=$(TZ=UTC0 git show --quiet --date='format-local:%Y-%m-%dT%H:%M:%S+00:00' --format="%cd")
node $script_dir/fns.js $project_dir/dist $TARGET_FILE $git_utc0_time_linux true;

cd $project_dir;

get_md5 $TARGET_FILE;
target_md5_value=$last_md5_value;
echo "[pack] mv3 (md5: $TARGET_FILE) $target_md5_value";
echo "[pack] artifact: $TARGET_FILE";
echo "[pack] md5: $target_md5_value";

echo "[pack] finished.";
