#Requires -Version 5.1
<#
    ERA.Core - Kernlogik des Exchange Recipient Admin Center.

    - Ermittelt den Cmdlet-Katalog (nur Cmdlets aus dem Recipient-Management-Snap-in
      bzw. im Demo-Modus aus dem Mock-Modul) inklusive Parameter-Metadaten.
    - Fuehrt Cmdlets ausschliesslich ueber Splatting aus (kein Invoke-Expression),
      prueft Cmdlet-Namen gegen die Whitelist und Parameter gegen die Metadaten.
    - Serialisiert Exchange-Objekte flach und JSON-tauglich.

    Muss unter Windows PowerShell 5.1 laufen (Snap-ins gibt es nur dort).
#>

Set-StrictMode -Version 2.0

$script:CommonParameters = @(
    'Verbose', 'Debug', 'ErrorAction', 'WarningAction', 'InformationAction', 'ProgressAction',
    'ErrorVariable', 'WarningVariable', 'InformationVariable', 'OutVariable', 'OutBuffer',
    'PipelineVariable', 'WhatIf', 'Confirm'
)

$script:Catalog = $null       # Hashtable Name -> Metadaten
$script:CommandLog = New-Object System.Collections.ArrayList
$script:MaxLogEntries = 500

function Get-EraParameterTypeInfo {
    param([Type]$Type)

    $info = [ordered]@{
        type       = $Type.Name
        fullType   = $Type.FullName
        kind       = 'text'
        isArray    = $false
        enumValues = $null
    }

    $elementType = $Type
    if ($Type.IsArray) {
        $info.isArray = $true
        $elementType = $Type.GetElementType()
    }
    elseif ($Type.IsGenericType) {
        $genericName = $Type.GetGenericTypeDefinition().Name
        if ($genericName -like 'Nullable*') {
            $elementType = $Type.GetGenericArguments()[0]
        }
        elseif ($genericName -match 'MultiValuedProperty|List|Collection|IEnumerable') {
            $info.isArray = $true
            $elementType = $Type.GetGenericArguments()[0]
        }
    }
    elseif ($Type.Name -match 'MultiValuedProperty|Collection$') {
        $info.isArray = $true
    }

    if ($elementType -eq [System.Management.Automation.SwitchParameter]) {
        $info.kind = 'switch'
    }
    elseif ($elementType -eq [bool]) {
        $info.kind = 'bool'
    }
    elseif ($elementType -eq [System.Security.SecureString]) {
        $info.kind = 'password'
    }
    elseif ($elementType -in @([int], [long], [int16], [uint32], [uint64], [double], [decimal])) {
        $info.kind = 'number'
    }
    elseif ($elementType -eq [datetime]) {
        $info.kind = 'datetime'
    }
    elseif ($elementType.IsEnum) {
        $info.kind = 'enum'
        $info.enumValues = @([Enum]::GetNames($elementType))
    }

    return $info
}

function Get-EraCommandMetadata {
    param([System.Management.Automation.CommandInfo]$Command)

    $sets = @()
    foreach ($set in $Command.ParameterSets) {
        $params = @()
        foreach ($p in $set.Parameters) {
            if ($script:CommonParameters -contains $p.Name) { continue }
            $typeInfo = Get-EraParameterTypeInfo -Type $p.ParameterType
            $validateSet = $null
            foreach ($attr in $p.Attributes) {
                if ($attr -is [System.Management.Automation.ValidateSetAttribute]) {
                    $validateSet = @($attr.ValidValues)
                }
            }
            if ($validateSet) {
                $typeInfo.kind = 'enum'
                $typeInfo.enumValues = $validateSet
            }
            $params += [ordered]@{
                name        = $p.Name
                mandatory   = [bool]$p.IsMandatory
                position    = $p.Position
                pipeline    = [bool]$p.ValueFromPipeline
                aliases     = @($p.Aliases)
                type        = $typeInfo.type
                fullType    = $typeInfo.fullType
                kind        = $typeInfo.kind
                isArray     = $typeInfo.isArray
                enumValues  = $typeInfo.enumValues
                helpMessage = $p.HelpMessage
            }
        }
        $sets += [ordered]@{
            name      = $set.Name
            isDefault = [bool]$set.IsDefault
            parameters = $params
        }
    }

    return [ordered]@{
        name          = $Command.Name
        verb          = $Command.Verb
        noun          = $Command.Noun
        parameterSets = $sets
    }
}

function Initialize-EraCatalog {
    <#
        Baut die Whitelist auf. Es werden nur Cmdlets aus der angegebenen Quelle
        (Snap-in oder Modul) zugelassen.
    #>
    param(
        [string]$PSSnapin,
        [string]$Module,
        [System.Management.Automation.CommandInfo[]]$Commands,
        [string[]]$Exclude = @()
    )

    if ($Commands) {
        $commands = $Commands
    }
    elseif ($PSSnapin) {
        $commands = Get-Command -PSSnapin $PSSnapin -CommandType Cmdlet, Function -ErrorAction Stop
    }
    elseif ($Module) {
        $commands = Get-Command -Module $Module -ErrorAction Stop
    }
    else {
        throw 'Initialize-EraCatalog: Es muss -PSSnapin, -Module oder -Commands angegeben werden.'
    }

    $script:Catalog = @{}
    foreach ($c in $commands) {
        if ($Exclude -contains $c.Name) { continue }
        if ($c.CommandType -notin @('Cmdlet', 'Function')) { continue }
        $script:Catalog[$c.Name] = @{
            Command  = $c
            Metadata = $null   # wird bei Bedarf erzeugt (teuer)
        }
    }
    return $script:Catalog.Count
}

function Get-EraCatalog {
    param([switch]$WithParameters)

    if (-not $script:Catalog) { throw 'Katalog ist nicht initialisiert.' }

    $result = @()
    foreach ($name in ($script:Catalog.Keys | Sort-Object)) {
        $entry = $script:Catalog[$name]
        if ($WithParameters) {
            if (-not $entry.Metadata) {
                $entry.Metadata = Get-EraCommandMetadata -Command $entry.Command
            }
            $result += $entry.Metadata
        }
        else {
            $result += [ordered]@{ name = $name; verb = $entry.Command.Verb; noun = $entry.Command.Noun }
        }
    }
    return , $result
}

function Get-EraCommandInfo {
    param([string]$Name)
    if (-not $script:Catalog -or -not $script:Catalog.ContainsKey($Name)) {
        throw "Das Cmdlet '$Name' ist nicht freigegeben."
    }
    $entry = $script:Catalog[$Name]
    if (-not $entry.Metadata) {
        $entry.Metadata = Get-EraCommandMetadata -Command $entry.Command
    }
    return $entry.Metadata
}

function ConvertTo-EraHashtable {
    <# Wandelt PSCustomObject aus ConvertFrom-Json (PS 5.1) rekursiv in Hashtables. #>
    param($InputObject)

    if ($null -eq $InputObject) { return $null }
    if ($InputObject -is [System.Management.Automation.PSCustomObject]) {
        $h = @{}
        foreach ($prop in $InputObject.PSObject.Properties) {
            $h[$prop.Name] = ConvertTo-EraHashtable $prop.Value
        }
        return $h
    }
    if ($InputObject -is [System.Collections.IEnumerable] -and $InputObject -isnot [string]) {
        $list = @()
        foreach ($item in $InputObject) { $list += , (ConvertTo-EraHashtable $item) }
        return , $list
    }
    return $InputObject
}

function ConvertTo-EraParameterValue {
    <# Bringt einen JSON-Wert in die Form, die der Parameter erwartet. #>
    param(
        [string]$CmdletName,
        [string]$ParameterName,
        [System.Management.Automation.ParameterMetadata]$Parameter,
        $Value
    )

    $type = $Parameter.ParameterType
    $typeInfo = Get-EraParameterTypeInfo -Type $type

    switch ($typeInfo.kind) {
        'switch' {
            return [System.Management.Automation.SwitchParameter]([bool]$Value)
        }
        'bool' {
            if ($Value -is [string]) { return ($Value -match '^(true|1|ja|yes|\$true)$') }
            return [bool]$Value
        }
        'password' {
            if ($null -eq $Value -or "$Value" -eq '') { throw "Parameter -$ParameterName darf nicht leer sein." }
            return (ConvertTo-SecureString -String ([string]$Value) -AsPlainText -Force)
        }
    }

    # Mehrwertige Eigenschaften: entweder Liste (ersetzen) oder @{Add=..;Remove=..}
    if ($Value -is [hashtable]) {
        $allowed = @('Add', 'Remove')
        $h = @{}
        foreach ($k in $Value.Keys) {
            $match = $allowed | Where-Object { $_ -ieq $k }
            if (-not $match) { throw "Ungueltiger Schluessel '$k' fuer -$ParameterName (erlaubt: Add, Remove)." }
            $h[$match] = @($Value[$k] | ForEach-Object { [string]$_ })
        }
        return $h
    }

    if ($Value -is [System.Array]) {
        return [string[]]@($Value | ForEach-Object { if ($null -ne $_) { [string]$_ } })
    }

    if ($Value -is [string] -and $Value -eq '' -and -not $typeInfo.isArray -and $typeInfo.kind -ne 'text') {
        return $null
    }

    # Alles andere uebernimmt die PowerShell-Parameterbindung (z. B. String -> SmtpAddress)
    return $Value
}

function Format-EraArgument {
    param($Value)

    if ($null -eq $Value) { return '$null' }
    if ($Value -is [System.Security.SecureString]) { return '(ConvertTo-SecureString "***" -AsPlainText -Force)' }
    if ($Value -is [System.Management.Automation.SwitchParameter]) { return $null }
    if ($Value -is [bool]) { if ($Value) { return '$true' } else { return '$false' } }
    if ($Value -is [int] -or $Value -is [long] -or $Value -is [double] -or $Value -is [decimal]) { return "$Value" }
    if ($Value -is [hashtable]) {
        $parts = @()
        foreach ($k in ($Value.Keys | Sort-Object)) {
            $parts += "$k=" + ((@($Value[$k]) | ForEach-Object { Format-EraArgument $_ }) -join ',')
        }
        return '@{' + ($parts -join '; ') + '}'
    }
    if ($Value -is [System.Array]) {
        if ($Value.Count -eq 0) { return '@()' }
        return (($Value | ForEach-Object { Format-EraArgument $_ }) -join ',')
    }
    return "'" + ([string]$Value).Replace("'", "''") + "'"
}

function Format-EraCommandLine {
    param([string]$Name, [System.Collections.IDictionary]$Parameters)

    # Identity/Name zuerst, Confirm zuletzt - so wie man es von Hand schreiben wuerde
    $keys = @($Parameters.Keys | Sort-Object { if ($_ -eq 'Identity') { 0 } elseif ($_ -eq 'Name') { 1 } elseif ($_ -eq 'Confirm') { 9 } else { 5 } })
    $line = $Name
    foreach ($k in $keys) {
        $v = $Parameters[$k]
        if ($v -is [System.Management.Automation.SwitchParameter]) {
            if ($v.IsPresent) { $line += " -$k" } else { $line += " -${k}:`$false" }
        }
        elseif ($k -eq 'Confirm' -and $v -eq $false) {
            $line += ' -Confirm:$false'
        }
        else {
            $line += " -$k " + (Format-EraArgument $v)
        }
    }
    return $line
}

function ConvertTo-EraValue {
    param($Value, [int]$MaxItems = 2000)

    if ($null -eq $Value) { return $null }
    if ($Value -is [string] -or $Value -is [bool] -or $Value -is [int] -or $Value -is [long] -or
        $Value -is [double] -or $Value -is [decimal] -or $Value -is [int16] -or $Value -is [uint32]) {
        return $Value
    }
    if ($Value -is [datetime]) { return $Value.ToString('o') }
    if ($Value -is [enum] -or $Value -is [guid]) { return $Value.ToString() }
    if ($Value -is [System.Collections.IDictionary]) { return [string]$Value }
    if ($Value -is [System.Collections.IEnumerable]) {
        $list = @()
        $i = 0
        foreach ($item in $Value) {
            if ($i -ge $MaxItems) { break }
            if ($null -eq $item) { continue }
            if ($item -is [string] -or $item -is [int] -or $item -is [bool]) { $list += , $item }
            else { $list += , $item.ToString() }
            $i++
        }
        return , $list
    }
    return $Value.ToString()
}

function ConvertTo-EraObject {
    <# Flache, JSON-taugliche Darstellung von Exchange-Objekten. #>
    param($InputObject, [string[]]$Select)

    $result = @()
    foreach ($obj in @($InputObject)) {
        if ($null -eq $obj) { continue }
        if ($obj -is [string] -or $obj.GetType().IsPrimitive) {
            $result += , [ordered]@{ Value = $obj }
            continue
        }
        $o = [ordered]@{}
        foreach ($prop in $obj.PSObject.Properties) {
            if ($prop.MemberType -notin @('Property', 'NoteProperty', 'ScriptProperty', 'AliasProperty', 'CodeProperty')) { continue }
            if ($Select -and $Select.Count -gt 0 -and ($Select -notcontains $prop.Name)) { continue }
            # Interne/irrelevante Eigenschaften der Exchange-Objekte ausblenden
            if ($prop.Name -in @('PSComputerName', 'RunspaceId', 'PSShowComputerName', 'ObjectState', 'IsValid', 'ExchangeVersion', 'OrganizationId', 'OriginatingServer', 'ObjectClass')) { continue }
            try { $val = $prop.Value } catch { $val = $null }
            $o[$prop.Name] = ConvertTo-EraValue $val
        }
        $result += , $o
    }
    return , $result
}

function Invoke-EraCmdlet {
    <#
        Fuehrt ein freigegebenes Cmdlet mit validierten Parametern aus.
        Rueckgabe: Hashtable mit ok, items, warnings, command, durationMs, error
    #>
    param(
        [Parameter(Mandatory)][string]$Name,
        [hashtable]$Parameters = @{},
        [string[]]$Select
    )

    if (-not $script:Catalog -or -not $script:Catalog.ContainsKey($Name)) {
        throw "Das Cmdlet '$Name' ist nicht freigegeben."
    }

    $command = $script:Catalog[$Name].Command
    $splat = [ordered]@{}

    foreach ($key in $Parameters.Keys) {
        $param = $command.Parameters.Values | Where-Object { $_.Name -ieq $key -or $_.Aliases -icontains $key } | Select-Object -First 1
        if (-not $param -or $script:CommonParameters -contains $param.Name) {
            throw "Unbekannter Parameter -$key fuer $Name."
        }
        $value = ConvertTo-EraParameterValue -CmdletName $Name -ParameterName $param.Name -Parameter $param -Value $Parameters[$key]
        if ($null -eq $value -and $param.ParameterType -ne [string]) {
            # Explizites null (JSON null) leert eine Eigenschaft, z. B. Set-Mailbox -ForwardingSmtpAddress $null.
            # Nur fuer Referenz- und Nullable-Typen; leere Zeichenketten werden weiterhin ignoriert.
            $pt = $param.ParameterType
            $nullable = (-not $pt.IsValueType) -or ($null -ne [Nullable]::GetUnderlyingType($pt))
            if ($null -eq $Parameters[$key] -and $nullable -and $pt -ne [System.Management.Automation.SwitchParameter]) { $splat[$param.Name] = $null }
            continue
        }
        $splat[$param.Name] = $value
    }

    $isRead = $command.Verb -eq 'Get'
    if (-not $isRead -and $command.Parameters.ContainsKey('Confirm')) {
        $splat['Confirm'] = $false
    }

    $commandLine = Format-EraCommandLine -Name $Name -Parameters $splat
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $warnings = @()
    $entry = [ordered]@{
        time       = (Get-Date).ToString('o')
        command    = $commandLine
        ok         = $false
        isRead     = $isRead
        durationMs = 0
        error      = $null
        count      = 0
    }

    try {
        $splatHt = @{}
        foreach ($k in $splat.Keys) { $splatHt[$k] = $splat[$k] }
        $output = & $command @splatHt -ErrorAction Stop -WarningVariable +warnVar 3>$null
        $sw.Stop()
        if ($warnVar) { $warnings = @($warnVar | ForEach-Object { [string]$_ }) }
        $items = ConvertTo-EraObject -InputObject $output -Select $Select
        # Ausgabe so, wie sie in einem PowerShell-Fenster erscheinen wuerde (fuer die Konsolenansicht)
        $outputText = $null
        if ($items.Count -gt 0) {
            try { $outputText = (@($output) | Select-Object -First 50 | Out-String -Width 200).TrimEnd() } catch { $outputText = $null }
            if ($items.Count -gt 50) { $outputText += [Environment]::NewLine + "... ($($items.Count - 50) weitere)" }
        }
        $entry.ok = $true
        $entry.count = $items.Count
        $entry.durationMs = $sw.ElapsedMilliseconds
        return [ordered]@{
            ok         = $true
            items      = $items
            warnings   = $warnings
            command    = $commandLine
            durationMs = $sw.ElapsedMilliseconds
            output     = $outputText
        }
    }
    catch {
        $sw.Stop()
        $msg = $_.Exception.Message
        $entry.error = $msg
        $entry.durationMs = $sw.ElapsedMilliseconds
        return [ordered]@{
            ok         = $false
            error      = $msg
            errorType  = $_.Exception.GetType().Name
            warnings   = $warnings
            command    = $commandLine
            durationMs = $sw.ElapsedMilliseconds
        }
    }
    finally {
        # Lesende Abfragen nicht protokollieren, sonst wird das Protokoll unbrauchbar
        if (-not $isRead -or -not $entry.ok) {
            [void]$script:CommandLog.Add($entry)
            while ($script:CommandLog.Count -gt $script:MaxLogEntries) { $script:CommandLog.RemoveAt(0) }
        }
    }
}

function Get-EraCommandLog {
    return , @($script:CommandLog.ToArray())
}

function Clear-EraCatalog {
    $script:Catalog = $null
}

function Test-EraCatalog {
    return [bool]$script:Catalog
}

Export-ModuleMember -Function Initialize-EraCatalog, Get-EraCatalog, Get-EraCommandInfo, Invoke-EraCmdlet,
    Get-EraCommandLog, Clear-EraCatalog, Test-EraCatalog, ConvertTo-EraHashtable, ConvertTo-EraObject, Format-EraCommandLine
