#!/usr/bin/env bash

if [[ -z "${BUILD_SOURCEVERSION}" ]]; then
  BUILD_SOURCEVERSION="$(git rev-parse HEAD)"
fi
export BUILD_SOURCEVERSION
