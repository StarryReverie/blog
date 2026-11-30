{
  lib,
  miniserve,
  rendered,
  writeShellScriptBin,
}:
writeShellScriptBin "blog-serve" ''
  exec ${lib.getExe miniserve} --spa --index index.html ${rendered}
''
