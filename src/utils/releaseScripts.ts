export interface ReleaseScriptOptions {
  version: string;
  repoUrl: string;
  workingDir: string;
  separateGitDir: string;
  gitUserName: string;
  gitUserEmail: string;
  commitSubject: string;
  commitBody: string;
}

export const DEFAULT_RELEASE_SCRIPT_OPTIONS: ReleaseScriptOptions = {
  version: '0.1.1',
  repoUrl: 'https://github.com/mwar-ru/mwai.git',
  workingDir: 'C:\\Users\\mwarr\\OneDrive\\Documents\\My_Docs\\Code\\Opencode\\mwai',
  separateGitDir: 'C:\\Other\\AI\\Builds\\GitRepos\\mwai.git',
  gitUserName: 'mwar_ru',
  gitUserEmail: 'megawar06ru@gmail.com',
  commitSubject: 'fix(ci): resolve Android SDK, esbuild peer conflict, Windows shell, and add CI Error Digest',
  commitBody:
    'Fix npm ERESOLVE (esbuild ^0.28.0), enforce bash shell on Windows runners, configure Android SDK/NDK directly with apksigner, add Send+Sync worker for Desktop Keep-Awake, and emit compact CI Error Digest summaries.',
};

function toCrLfWithBom(content: string): string {
  const normalized = content.replace(/\r?\n/g, '\r\n');
  return `\uFEFF${normalized}`;
}

export function generateReleasePs1(opts: ReleaseScriptOptions): string {
  const tag = `v${opts.version.replace(/^v/, '')}`;
  const zipName = `mwai-${tag}.zip`;
  const script = `#Requires -Version 7.0
$ErrorActionPreference = 'Stop'

$Version = '${opts.version}'
$Tag = '${tag}'
$RepoDir = '${opts.workingDir}'
$SeparateGitDir = '${opts.separateGitDir}'
$ZipName = '${zipName}'
$DownloadsZip = Join-Path ([Environment]::GetFolderPath('UserProfile')) "Downloads\\$ZipName"
$LocalZip = Join-Path $PSScriptRoot $ZipName
$ZipPath = if (Test-Path $LocalZip) { $LocalZip } else { $DownloadsZip }
$SelfPath = $MyInvocation.MyCommand.Path

function Invoke-Release {
    Write-Host "=== mwai Release $Tag ===" -ForegroundColor Cyan
    if (-not (Test-Path $ZipPath)) {
        throw "Не найден архив $ZipName (искал в $LocalZip и $DownloadsZip)."
    }
    if (-not (Test-Path $RepoDir)) {
        New-Item -ItemType Directory -Path $RepoDir -Force | Out-Null
    }

    Set-Location $RepoDir

    # Восстановление указателя .git на внешнюю базу вне OneDrive
    $GitPointer = Join-Path $RepoDir '.git'
    $ExpectedGitDir = ($SeparateGitDir -replace '\\\\', '/')
    if (-not (Test-Path $GitPointer)) {
        if (-not (Test-Path $SeparateGitDir)) {
            git init --separate-git-dir="$SeparateGitDir" -b main
            git remote add origin '${opts.repoUrl}'
        } else {
            Set-Content -Path $GitPointer -Value "gitdir: $ExpectedGitDir" -Encoding ASCII
        }
    }

    # Проверка и починка незавершённых rebase / merge
    if (Test-Path (Join-Path $SeparateGitDir 'rebase-merge')) { git rebase --abort }
    if (Test-Path (Join-Path $SeparateGitDir 'MERGE_HEAD')) { git merge --abort }

    git config user.name '${opts.gitUserName}'
    git config user.email '${opts.gitUserEmail}'
    git config core.autocrlf false
    git config core.longpaths true

    # Синхронизация с origin/main (если ветка уже существует)
    git fetch origin --tags 2>$null
    $HasRemoteMain = git ls-remote --heads origin main
    if ($HasRemoteMain) {
        git pull --rebase --autostash origin main
    }

    # Распаковка архива поверх рабочей папки НЕ трогая .git и локальные файлы вроде icon.png / AGENTS.md
    $TempExtract = Join-Path ([System.IO.Path]::GetTempPath()) "mwai_unpack_$Tag"
    if (Test-Path $TempExtract) { Remove-Item $TempExtract -Recurse -Force }
    Expand-Archive -Path $ZipPath -DestinationPath $TempExtract -Force

    Get-ChildItem -Path $TempExtract -Force | ForEach-Object {
        if ($_.Name -eq '.git') { return }
        Copy-Item -Path $_.FullName -Destination $RepoDir -Recurse -Force
    }
    Remove-Item $TempExtract -Recurse -Force

    git add -A
    $Status = git status --porcelain
    if ($Status) {
        git commit -m "${opts.commitSubject}" -m "${opts.commitBody}"
    } else {
        Write-Host "Нет новых изменений для коммита." -ForegroundColor Yellow
    }

    git branch -M main
    git push -u origin main
    git tag -f -a $Tag -m "Release $Tag"
    git push -f origin $Tag

    if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }
    Write-Host "Релиз $Tag успешно опубликован в origin/main!" -ForegroundColor Green
    if ($SelfPath -and (Test-Path $SelfPath)) { Remove-Item $SelfPath -Force }
}

while ($true) {
    try {
        Invoke-Release
        break
    } catch {
        Write-Host "Ошибка публикации: $($_.Exception.Message)" -ForegroundColor Red
        $Choice = Read-Host "[R] Повторить / [D] Удалить скрипт / [Enter] Выйти"
        if ($Choice -ieq 'R') { continue }
        if ($Choice -ieq 'D' -and $SelfPath -and (Test-Path $SelfPath)) { Remove-Item $SelfPath -Force }
        break
    }
}
`;
  return toCrLfWithBom(script);
}

export function generateSetupDevicePs1(opts: ReleaseScriptOptions): string {
  const normalizedGitDir = opts.separateGitDir.replace(/\\/g, '/');
  const script = `#Requires -Version 7.0
$ErrorActionPreference = 'Stop'

Write-Host "=== Настройка рабочего места mwai (OneDrive + --separate-git-dir) ===" -ForegroundColor Cyan

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host "Git не найден, устанавливаю через winget..." -ForegroundColor Yellow
    winget install --id Git.Git -e --source winget
}

$RepoDir = '${opts.workingDir}'
$SeparateGitDir = '${opts.separateGitDir}'

New-Item -ItemType Directory -Path $RepoDir -Force | Out-Null
New-Item -ItemType Directory -Path (Split-Path $SeparateGitDir -Parent) -Force | Out-Null

Set-Location $RepoDir
if (-not (Test-Path $SeparateGitDir)) {
    git init --separate-git-dir="$SeparateGitDir" -b main
} else {
    Set-Content -Path (Join-Path $RepoDir '.git') -Value "gitdir: ${normalizedGitDir}" -Encoding ASCII
}

git config user.name '${opts.gitUserName}'
git config user.email '${opts.gitUserEmail}'
git config core.autocrlf false
git config core.longpaths true
git config credential.helper manager

$ExistingRemote = git remote get-url origin 2>$null
if (-not $ExistingRemote) {
    git remote add origin '${opts.repoUrl}'
} else {
    git remote set-url origin '${opts.repoUrl}'
}

Write-Host "Готово! Рабочая папка: $RepoDir" -ForegroundColor Green
Write-Host "База Git вне OneDrive: $SeparateGitDir" -ForegroundColor Green
`;
  return toCrLfWithBom(script);
}

export function generateCheckGitIdentityPs1(opts: ReleaseScriptOptions): string {
  const script = `#Requires -Version 7.0
$RepoDir = '${opts.workingDir}'
Set-Location $RepoDir
Write-Host "=== Проверка Git Identity (mwai) ===" -ForegroundColor Cyan
Write-Host "Working Tree : $RepoDir"
Write-Host ".git pointer : $(Get-Content (Join-Path $RepoDir '.git') -Raw)"
Write-Host "user.name    : $(git config user.name)"
Write-Host "user.email   : $(git config user.email)"
Write-Host "autocrlf     : $(git config core.autocrlf)"
Write-Host "longpaths    : $(git config core.longpaths)"
Write-Host "origin       : $(git remote get-url origin)"
`;
  return toCrLfWithBom(script);
}

export function buildPwshRunCommand(scriptFilename: string): string {
  return `pwsh -ExecutionPolicy Bypass -File "$env:USERPROFILE\\Downloads\\${scriptFilename}"`;
}

